"use client";

import Link from "next/link";
import { usePathname } from "next/navigation";
import { useEffect, useState } from "react";
import {
  LayoutDashboard, Users, TrendingUp, ListChecks, MessagesSquare,
  Target, Settings, Trophy, Map, Menu, X, LogOut,
  PanelLeftClose, PanelLeftOpen, Footprints, Receipt, RefreshCw, Wallet, ShieldAlert, History, Crown, Wrench, BadgeDollarSign, HeartHandshake, LifeBuoy, Megaphone, Sunrise, FileText, type LucideIcon, Gauge, LineChart, KanbanSquare, Network,
} from "lucide-react";
import { cn } from "@/lib/utils";
import { Button } from "@/components/ui/button";
import { Badge } from "@/components/ui/badge";
import type { ItemNav } from "@/lib/nav";
import { ROTULO_PERFIL, type Usuario } from "@/lib/tipos";
import { LogoInterlig } from "@/components/marca/logo-interlig";
import { SinoNotificacoes } from "@/components/layout/sino-notificacoes";
import { BotaoInstalarApp } from "@/components/pwa/botao-instalar";
import { InterruptorTema } from "@/components/layout/interruptor-tema";

const ICONES: Record<string, LucideIcon> = {
  Gauge, LineChart, KanbanSquare, Network, LayoutDashboard, Users, TrendingUp, ListChecks, MessagesSquare, Target, Settings, Trophy, Map, Footprints, Receipt, RefreshCw, Wallet, ShieldAlert, History, Crown, Wrench, BadgeDollarSign, HeartHandshake, LifeBuoy, Megaphone, Sunrise, FileText,
};

const CHAVE_RECOLHIDO = "interlig-menu-recolhido";

export function AppShell({
  usuario,
  itens,
  atualizadoEm,
  children,
}: {
  usuario: Usuario;
  itens: ItemNav[];
  atualizadoEm: string;
  children: React.ReactNode;
}) {
  const caminho = usePathname();
  const [aberto, setAberto] = useState(false);
  // menu do celular aberto: a página de trás não rola junto
  useEffect(() => {
    if (!aberto) return;
    const antes = document.body.style.overflow;
    document.body.style.overflow = "hidden";
    return () => {
      document.body.style.overflow = antes;
    };
  }, [aberto]);

  // menu lateral recolhido (desktop) — preferência lembrada no navegador
  const [recolhido, setRecolhido] = useState(false);
  useEffect(() => {
    setRecolhido(localStorage.getItem(CHAVE_RECOLHIDO) === "1");
  }, []);
  function alternarRecolhido() {
    setRecolhido((v) => {
      localStorage.setItem(CHAVE_RECOLHIDO, v ? "0" : "1");
      return !v;
    });
  }

  const renderLinks = (compacto: boolean) => (
    <nav className="flex flex-col gap-1">
      {itens.map((item) => {
        const Icone = ICONES[item.icone] ?? LayoutDashboard;
        const casa = (href: string) => caminho === href || caminho.startsWith(href + "/");
        // o item mais específico ganha (GRR Técnico dentro do GRR)
        const ativo = (casa(item.href) || (item.ativoEm ? casa(item.ativoEm) : false)) && !itens.some((o) => o.href.length > item.href.length && o.href.startsWith(item.href + "/") && casa(o.href));
        return (
          <Link
            key={item.href}
            href={item.href}
            onClick={() => setAberto(false)}
            title={compacto ? item.rotulo : undefined}
            className={cn(
              "flex items-center gap-3 rounded-md py-2.5 text-sm font-medium transition-colors",
              compacto ? "justify-center px-0" : "px-3",
              ativo
                ? "tema-menu-ativo bg-primary text-primary-foreground"
                : "text-muted-foreground hover:bg-accent hover:text-foreground"
            )}
          >
            <Icone className="h-4 w-4 shrink-0" />
            {!compacto && item.rotulo}
          </Link>
        );
      })}
    </nav>
  );

  return (
    <div className="tema-app min-h-screen bg-muted/30">
      {/* Barra superior — mobile-first (CLAUDE.md), no marinho da marca */}
      <header className="tema-topo sticky top-0 z-30 flex h-14 items-center gap-2 border-b border-white/10 bg-interlig-marinho px-3 text-white sm:gap-3 sm:px-4 lg:px-6">
        <Button
          variant="ghost"
          size="icon"
          className="text-white hover:bg-white/10 hover:text-white lg:hidden"
          onClick={() => setAberto((v) => !v)}
          aria-label="Abrir menu"
        >
          {aberto ? <X className="h-5 w-5" /> : <Menu className="h-5 w-5" />}
        </Button>

        <Link href="/" className="flex shrink-0 items-center" aria-label="Início">
          <LogoInterlig variante="clara" tamanho="sm" />
        </Link>
        <span className="hidden text-sm text-white/60 md:inline">· Inteligência Comercial</span>

        <div className="ml-auto flex min-w-0 items-center gap-2 sm:gap-3">
          <span className="hidden text-xs text-white/60 sm:inline">{atualizadoEm}</span>
          <BotaoInstalarApp />
          <SinoNotificacoes />
          <InterruptorTema />
          <Badge className="hidden border-transparent bg-interlig-ceu/25 text-interlig-claro sm:inline-flex">
            {ROTULO_PERFIL[usuario.perfil]}
          </Badge>
          <form action="/api/sair" method="post">
            <Button
              variant="ghost"
              size="icon"
              type="submit"
              aria-label="Sair"
              title="Sair"
              className="text-white/80 hover:bg-white/10 hover:text-white"
            >
              <LogOut className="h-4 w-4" />
            </Button>
          </form>
        </div>
      </header>

      <div className="flex">
        {/* Menu lateral — desktop (recolhível) */}
        <aside
          className={cn(
            "tema-menu hidden shrink-0 border-r bg-background p-3 transition-[width] duration-200 lg:block",
            recolhido ? "w-16" : "w-60"
          )}
        >
          <div className={cn("mb-2 flex", recolhido ? "justify-center" : "justify-end")}>
            <Button
              variant="ghost"
              size="icon"
              onClick={alternarRecolhido}
              aria-label={recolhido ? "Expandir menu" : "Recolher menu"}
              title={recolhido ? "Expandir menu" : "Recolher menu"}
              className="h-8 w-8 text-muted-foreground hover:text-foreground"
            >
              {recolhido ? <PanelLeftOpen className="h-4 w-4" /> : <PanelLeftClose className="h-4 w-4" />}
            </Button>
          </div>
          {!recolhido && (
            <div className="mb-4 px-3">
              <p className="truncate text-sm font-medium">{usuario.nome}</p>
              <p className="truncate text-xs text-muted-foreground">{usuario.email}</p>
            </div>
          )}
          {renderLinks(recolhido)}
        </aside>

        {/* Menu lateral — mobile */}
        {aberto && (
          <div className="fixed inset-0 z-20 lg:hidden">
            <div className="absolute inset-0 bg-black/40" onClick={() => setAberto(false)} />
            {/* rola por conta própria (29/11/2026): no iPhone a gaveta passava da
                tela e o dedo rolava a página de trás — os últimos módulos sumiam */}
            <aside className="tema-menu absolute bottom-0 left-0 top-14 w-64 overflow-y-auto overscroll-contain border-r bg-background p-3 pb-[max(0.75rem,env(safe-area-inset-bottom))]">
              <div className="mb-4 px-3 pt-2">
                <p className="truncate text-sm font-medium">{usuario.nome}</p>
                <p className="truncate text-xs text-muted-foreground">{usuario.email}</p>
                <p className="mt-1 text-xs font-medium text-primary">{ROTULO_PERFIL[usuario.perfil]}</p>
              </div>
              {renderLinks(false)}
            </aside>
          </div>
        )}

        <main className="min-w-0 flex-1 overflow-x-clip p-4 lg:p-6">{children}</main>
      </div>
    </div>
  );
}
