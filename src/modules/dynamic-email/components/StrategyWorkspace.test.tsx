import React from "react";
import { renderToStaticMarkup } from "react-dom/server";
import { it, expect } from "vitest";
import { StrategyWorkspace } from "./DynamicEmailWorkspace";
import { parsePlanLink } from "../domain/planLink";
import type { EmailStrategy, ProductContext } from "../domain/management";
import { VDV_SAMPLES } from "../domain/vaiDeVisa";
it("pede uma frente antes de mostrar os parceiros e mantém as três frentes visíveis", () => {
  const html = renderToStaticMarkup(
    <StrategyWorkspace
      rulers={[]}
      vdvData={{ briefing: [], movimento: [] }}
      vdvSample={VDV_SAMPLES[0].sample}
      onVdvSample={() => {}}
      today="2026-11-05"
      onDate={() => {}}
      strategies={[]}
      contexts={[]}
      guardrails={[]}
      rows={[]}
      syncState="Teste"
      onRefresh={() => {}}
      onSaved={() => {}}
      onSavedContext={() => {}}
      onSavedGuardrail={() => {}}
    />,
  );
  expect(html).toContain("Selecione uma frente");
  expect(html).toContain("Aquisição");
  expect(html).toContain("Ciclo de Vida");
  expect(html).toContain("Rentabilização");
  expect(html).not.toContain("Ficha de Produto");
  expect(html).not.toContain("Buscar no plano");
});

const strategyFor = (tier: string): EmailStrategy => ({
  id: tier, campaignGroupId: tier, partner: "Super Nosso", segment: `CRM ${tier}`,
  rulerProduct: `Nosso Pay Visa ${tier}`, secondaryBenefits: [],
  technicalStatus: "draft", editorialStatus: "draft", visualStatus: "draft",
  certificationStatus: "not_tested", fieldProvenance: {}, version: 1,
  updatedByType: "system", updateSource: "system",
});

const tiers = ["Classic", "Platinum"];
const strategies = tiers.map(strategyFor);
const contexts: ProductContext[] = strategies.map((item) => ({
  id: item.id, partner: item.partner, product: item.rulerProduct!,
  status: "active", version: 1, differentiators: [],
}));

it.each(tiers)("abre a ficha e a régua %s do Super Nosso", (tier) => {
  const slug = tier.toLowerCase();
  const html = renderToStaticMarkup(
    <StrategyWorkspace
      initialLink={parsePlanLink(`?fabrica=plano&frente=aquisicao&parceiro=super-nosso&produto=nosso-pay-visa-${slug}&regua=crm-${slug}`)}
      rulers={[]}
      vdvData={{ briefing: [], movimento: [] }}
      vdvSample={VDV_SAMPLES[0].sample}
      onVdvSample={() => {}}
      today="2026-11-05"
      onDate={() => {}}
      strategies={strategies}
      contexts={contexts}
      guardrails={[]}
      rows={[]}
      syncState="Teste"
      onRefresh={() => {}}
      onSaved={() => {}}
      onSavedContext={() => {}}
      onSavedGuardrail={() => {}}
    />,
  );
  expect(html).toMatch(new RegExp(`aria-selected="true"[^>]*>Nosso Pay Visa ${tier}<`));
  expect(html).toContain(`<option value="CRM ${tier}" selected="">`);
  expect(html).toContain(`Ficha de Produto — Nosso Pay Visa ${tier}`);
});
