import { NextRequest, NextResponse } from "next/server";

export const runtime = "nodejs";
export const dynamic = "force-dynamic";

const COINGECKO_URL = "https://api.coingecko.com/api/v3";
const SUPPORTED_CURRENCIES = new Set(["brl", "eur", "usd"]);
const ID_PATTERN = /^[a-z0-9][a-z0-9-]{0,63}$/;

type CryptoRequestKind = "history" | "markets" | "prices";

function getValidatedIds(raw: string | null) {
  const ids = (raw ?? "")
    .split(",")
    .map((id) => id.trim().toLowerCase())
    .filter(Boolean);
  if (!ids.length || ids.length > 100 || ids.some((id) => !ID_PATTERN.test(id))) return null;
  return Array.from(new Set(ids));
}

function getValidatedCurrency(raw: string | null) {
  const currency = (raw ?? "").trim().toLowerCase();
  return SUPPORTED_CURRENCIES.has(currency) ? currency : null;
}

function getCoinGeckoUrl(request: NextRequest) {
  const kind = request.nextUrl.searchParams.get("kind") as CryptoRequestKind | null;
  const currency = getValidatedCurrency(request.nextUrl.searchParams.get("currency"));
  const ids = getValidatedIds(request.nextUrl.searchParams.get("ids") ?? request.nextUrl.searchParams.get("id"));
  if (!kind || !["history", "markets", "prices"].includes(kind) || !currency || !ids) {
    return null;
  }

  const query = new URLSearchParams();
  query.set("vs_currency", currency);
  query.set("ids", ids.join(","));

  if (kind === "history") {
    if (ids.length !== 1) return null;
    return `${COINGECKO_URL}/coins/${encodeURIComponent(ids[0])}/market_chart?vs_currency=${currency}&days=365`;
  }
  if (kind === "markets") {
    query.set("price_change_percentage", "24h");
    return `${COINGECKO_URL}/coins/markets?${query.toString()}`;
  }

  query.delete("ids");
  query.set("vs_currencies", currency);
  query.set("include_24hr_change", "true");
  return `${COINGECKO_URL}/simple/price?ids=${encodeURIComponent(ids.join(","))}&vs_currencies=${currency}&include_24hr_change=true`;
}

export async function GET(request: NextRequest) {
  const targetUrl = getCoinGeckoUrl(request);
  if (!targetUrl) {
    return NextResponse.json({ error: "Invalid crypto market-data request." }, { status: 400 });
  }

  try {
    const response = await fetch(targetUrl, {
      cache: "no-store",
      headers: { accept: "application/json" },
    });
    const body = await response.text();
    return new NextResponse(body, {
      status: response.status,
      headers: {
        "content-type": response.headers.get("content-type") ?? "application/json",
        "cache-control": "no-store",
      },
    });
  } catch {
    return NextResponse.json({ error: "Crypto market data is unavailable." }, { status: 502 });
  }
}
