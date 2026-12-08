"use node";

import { initWasm, Resvg } from "@resvg/resvg-wasm";
import { v } from "convex/values";
import { readFileSync } from "node:fs";
import { createRequire } from "node:module";

import { internal } from "../_generated/api";
import { internalAction } from "../_generated/server";
import { cardFonts } from "./font";

let ready: Promise<void> | undefined;
const fonts = cardFonts.map((b64) => new Uint8Array(Buffer.from(b64, "base64")));

function load() {
  ready ??= initWasm(readFileSync(createRequire(import.meta.url).resolve("@resvg/resvg-wasm/index_bg.wasm")));
  return ready;
}

const escape = (s: string) => s.replace(/[&<>"]/g, (c) => `&#${c.charCodeAt(0)};`);

const options = { font: { fontBuffers: fonts, loadSystemFonts: false, defaultFontFamily: "Pinyon Script" } };
const SIZE = 96;
const MAX_WIDTH = 900;
const card = (name: string, size: number, background = "") =>
  `<svg xmlns="http://www.w3.org/2000/svg" width="1080" height="1350" viewBox="0 0 1080 1350">${background}
<text x="540" y="700" text-anchor="middle" font-family="Pinyon Script" font-size="${size}" fill="#9B0D17">${escape(name)}</text></svg>`;

async function drawCard(name: string) {
  await load();
  // Measure the name alone, then shrink it so a long one never runs off the card.
  const measure = new Resvg(card(name, SIZE), options);
  const width = measure.getBBox()?.width ?? 0;
  measure.free();
  const size = width > MAX_WIDTH ? (SIZE * MAX_WIDTH) / width : SIZE;
  const resvg = new Resvg(card(name, size, '<rect width="1080" height="1350" fill="#F7F1E6"/>'), options);
  const png = resvg.render().asPng();
  resvg.free();
  return png;
}

export const renderCard = internalAction({
  args: { partyId: v.id("parties") },
  returns: v.null(),
  handler: async (ctx, { partyId }) => {
    const target = await ctx.runQuery(internal.cards.store.cardTarget, { partyId });
    if (!target) return null;
    const png = await drawCard(target.name);
    const storageId = await ctx.storage.store(new Blob([new Uint8Array(png)], { type: "image/png" }));
    await ctx.runMutation(internal.cards.store.saveCard, { partyId, storageId, name: target.name });
    return null;
  },
});
