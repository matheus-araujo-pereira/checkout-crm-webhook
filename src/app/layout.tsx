import type { Metadata } from "next";
import "./globals.css";

export const metadata: Metadata = {
  title: "Checkout & CRM Webhook Flow | Portfólio Matheus Araujo Pereira",
  description:
    "Showcase full-stack em português (pt-BR) de captura pré-checkout, processamento idempotente de webhooks de pagamento com validação HMAC-SHA256 e sincronização segmentada com CRM.",
};

export default function RootLayout({
  children,
}: Readonly<{
  children: React.ReactNode;
}>) {
  return (
    <html lang="pt-BR">
      <body className="min-h-screen bg-[#090d16] text-slate-100 antialiased selection:bg-emerald-500/30 selection:text-emerald-200">
        {children}
      </body>
    </html>
  );
}
