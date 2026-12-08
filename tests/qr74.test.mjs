import test from "node:test";
import assert from "node:assert/strict";
import { qrMatrix, qrPath } from "../frontend/src/qr74.js";

const URL = "otpauth://totp/Lot-ly:you%40example.com?secret=JBSWY3DPEHPK3PXPJBSWY3DPEHPK3PXP&issuer=Lot-ly";

test("QR grid for a two-step setup link is square, has the three finder squares and a timing row", async () => {
  const g = await qrMatrix(URL);
  const n = g.length;
  assert.ok(n >= 21 && (n - 21) % 4 === 0, "a valid QR size");
  assert.ok(g.every(r => r.length === n));
  const finder = (r0, c0) => { for (let i = 0; i < 7; i++) for (let j = 0; j < 7; j++) { const edge = i === 0 || i === 6 || j === 0 || j === 6; const core = i >= 2 && i <= 4 && j >= 2 && j <= 4; assert.equal(g[r0 + i][c0 + j], edge || core, `finder ${r0},${c0} at ${i},${j}`); } };
  finder(0, 0); finder(0, n - 7); finder(n - 7, 0);
  for (let i = 8; i < n - 8; i++) assert.equal(g[6][i], i % 2 === 0, "timing pattern");
});

test("QR output is deterministic and depends on the text", async () => {
  assert.deepEqual(await qrMatrix(URL), await qrMatrix(URL));
  assert.notDeepEqual(await qrMatrix(URL), await qrMatrix(URL + "x"));
});

test("QR svg path redraws exactly the dark squares", async () => {
  const g = await qrMatrix(URL);
  const back = g.map(r => r.map(() => false));
  for (const m of qrPath(g).matchAll(/M(\d+) (\d+)h(\d+)v1h-\d+z/g)) for (let i = 0; i < +m[3]; i++) back[+m[2]][+m[1] + i] = true;
  assert.deepEqual(back, g);
});
