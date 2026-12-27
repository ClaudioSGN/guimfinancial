import { ImageResponse } from "next/og";

export const runtime = "edge";
export const alt = "GuimFinancial — painel financeiro pessoal";
export const size = { width: 1200, height: 630 };
export const contentType = "image/png";

export default function OpenGraphImage() {
  return new ImageResponse(
    (
      <div
        style={{
          width: "100%",
          height: "100%",
          display: "flex",
          flexDirection: "column",
          justifyContent: "space-between",
          padding: "72px",
          background: "#0b0b0b",
          color: "#f5f1e8",
          fontFamily: "Arial",
        }}
      >
        <div style={{ display: "flex", alignItems: "center", gap: "18px", color: "#a7a39a", fontSize: 28 }}>
          <div style={{ display: "flex", alignItems: "center", justifyContent: "center", width: 62, height: 62, borderRadius: 18, background: "#4ebe96", color: "#0b0b0b", fontWeight: 700 }}>GF</div>
          GuimFinancial
        </div>
        <div style={{ display: "flex", flexDirection: "column", gap: "20px", maxWidth: 930 }}>
          <div style={{ color: "#4ebe96", fontSize: 22, letterSpacing: "0.16em", textTransform: "uppercase" }}>clareza para o seu dinheiro</div>
          <div style={{ fontSize: 72, lineHeight: 1.05, fontWeight: 700, letterSpacing: "-0.05em" }}>Seu dinheiro, em perspectiva.</div>
          <div style={{ color: "#cfc9bc", fontSize: 28 }}>Contas, cartões, orçamento e investimentos em um só lugar.</div>
        </div>
        <div style={{ display: "flex", gap: "12px", color: "#706c63", fontSize: 20 }}>guimfinancial.app</div>
      </div>
    ),
    size,
  );
}