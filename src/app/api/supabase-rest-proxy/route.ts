import { NextRequest, NextResponse } from "next/server";

export const runtime = "nodejs";
export const dynamic = "force-dynamic";

const supabaseUrl = process.env.NEXT_PUBLIC_SUPABASE_URL;
const UPSTREAM_HEADER_ALLOWLIST = new Set([
  "accept",
  "accept-profile",
  "apikey",
  "authorization",
  "content-profile",
  "content-type",
  "prefer",
  "range",
  "range-unit",
  "x-client-info",
  "x-supabase-api-version",
]);

type ProxyRequestPayload = {
  path?: string;
  method?: string;
  headers?: Record<string, string>;
  bodyBase64?: string | null;
};

function buildProxyError(message: string, status = 500) {
  return NextResponse.json({ error: "network_error", message }, { status });
}

function getTargetUrl(targetPath: string | undefined) {
  if (!supabaseUrl) {
    return { error: buildProxyError("Supabase URL is missing from server environment.") };
  }

  if (!targetPath || !targetPath.startsWith("/rest/v1/")) {
    return { error: buildProxyError("Proxy target path is invalid.", 400) };
  }

  const baseUrl = new URL(supabaseUrl);
  const targetUrl = new URL(targetPath, baseUrl);
  if (targetUrl.origin !== baseUrl.origin) {
    return { error: buildProxyError("Proxy target origin is not allowed.", 400) };
  }

  return { targetUrl };
}

function getMissingColumn(message: string) {
  const match = message.match(
    /column ["']?(?:[a-zA-Z0-9_]+\.)*([a-zA-Z0-9_]+)["']? does not exist/i,
  );
  return match?.[1] ?? null;
}

function removeMissingSelectColumn(targetUrl: URL, missingColumn: string) {
  const select = targetUrl.searchParams.get("select");
  if (!select) return null;
  const columns = select.split(",").map((column) => column.trim());
  const nextColumns = columns.filter((column) => {
    const leafColumn = column.split("(")[0]?.trim().split(":").at(-1)?.trim();
    return leafColumn !== missingColumn;
  });
  if (nextColumns.length === columns.length || !nextColumns.length) return null;
  const retryUrl = new URL(targetUrl.toString());
  retryUrl.searchParams.set("select", nextColumns.join(","));
  return retryUrl;
}

async function fetchSupabase(targetUrl: URL, method: string, headers: Headers, body?: ArrayBuffer) {
  const response = await fetch(targetUrl.toString(), {
    method,
    headers,
    body,
    cache: "no-store",
    redirect: "manual",
  });
  const responseBody =
    method === "HEAD" || response.status === 204 || response.status === 205 || response.status === 304
      ? null
      : await response.arrayBuffer();
  return { response, responseBody };
}

async function forwardSupabaseRequest(payload: ProxyRequestPayload) {
  const normalizedMethod = (payload.method ?? "GET").toUpperCase();
  const { targetUrl, error } = getTargetUrl(payload.path);
  if (error) return error;

  const upstreamHeaders = new Headers();
  for (const [key, value] of Object.entries(payload.headers ?? {})) {
    if (UPSTREAM_HEADER_ALLOWLIST.has(key.toLowerCase())) {
      upstreamHeaders.set(key, value);
    }
  }

  const body =
    normalizedMethod === "GET" || normalizedMethod === "HEAD" || !payload.bodyBase64
      ? undefined
      : Uint8Array.from(Buffer.from(payload.bodyBase64, "base64")).buffer as ArrayBuffer;

  try {
    let { response: upstreamResponse, responseBody } = await fetchSupabase(
      targetUrl,
      normalizedMethod,
      upstreamHeaders,
      body,
    );

    // Older GuimFinancial schemas can lack columns added later. Retry read-only
    // select requests without the missing projection column so the browser does
    // not receive a noisy 400 for a compatible fallback response.
    if (normalizedMethod === "GET") {
      let retryUrl: URL | null = targetUrl;
      for (let attempt = 0; attempt < 12 && upstreamResponse.status === 400; attempt += 1) {
        const errorText = new TextDecoder().decode(responseBody ?? new ArrayBuffer(0));
        const missingColumn = getMissingColumn(errorText);
        retryUrl = missingColumn && retryUrl
          ? removeMissingSelectColumn(retryUrl, missingColumn)
          : null;
        if (!retryUrl) break;
        const retry = await fetchSupabase(retryUrl, normalizedMethod, upstreamHeaders, body);
        upstreamResponse = retry.response;
        responseBody = retry.responseBody;
      }
    }

    const responseHeaders = new Headers(upstreamResponse.headers);
    responseHeaders.delete("content-length");
    responseHeaders.delete("content-encoding");
    responseHeaders.delete("transfer-encoding");
    responseHeaders.set("x-guimfinancial-supabase-rest-proxy", "1");

    return new NextResponse(responseBody, {
      status: upstreamResponse.status,
      statusText: upstreamResponse.statusText,
      headers: responseHeaders,
    });
  } catch (requestError) {
    const message =
      requestError instanceof Error ? requestError.message : "Unknown proxy request failure.";
    return buildProxyError(`Cannot reach Supabase from proxy: ${message}`);
  }
}

export async function POST(request: NextRequest) {
  try {
    const payload = (await request.json()) as ProxyRequestPayload;
    return forwardSupabaseRequest(payload);
  } catch (error) {
    const message = error instanceof Error ? error.message : "Invalid proxy payload.";
    return buildProxyError(message, 400);
  }
}
