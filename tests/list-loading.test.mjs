import { test } from "node:test";
import assert from "node:assert/strict";
import { appendGroup, atLeast, nextOffset } from "../lib/list-loading.js";

const designs = (from, count) => Array.from({ length: count }, (_, i) => ({ id: `d${from + i}` }));

test("groups are joined past 96 designs, up to the last incomplete one", () => {
  let list = { items: designs(0, 24), total: 155, more: true, offset: 0, q: "", pod: "" };
  const offsets = [];
  while (list.more) {
    const offset = nextOffset(list);
    offsets.push(offset);
    const items = designs(offset, Math.min(24, 155 - offset));
    list = appendGroup(list, { items, total: 155, more: offset + items.length < 155 });
  }
  assert.deepEqual(offsets, [24, 48, 72, 96, 120, 144]);
  assert.equal(list.items.length, 155);
  assert.equal(list.added, 11);
});

test("repeated designs are dropped without asking for the same group again, and an empty group ends the list", () => {
  const list = appendGroup({ items: designs(0, 24), total: 60, more: true, offset: 0 }, { items: designs(20, 24), total: 60, more: true });
  assert.equal(list.items.length, 44);
  assert.equal(nextOffset(list), 48);
  assert.equal(appendGroup(list, { items: [], total: 60, more: true }).more, false);
});

test("the loader time counts from the start of the request and stops when the request is cancelled", async () => {
  const { signal } = new AbortController();
  let start = performance.now();
  await atLeast(60, start, signal);
  assert.ok(performance.now() - start >= 60);

  start = performance.now();
  await atLeast(60, start - 500, signal);
  assert.ok(performance.now() - start < 40, "a slow answer is not delayed further");

  const cancelled = new AbortController();
  const waiting = atLeast(10_000, performance.now(), cancelled.signal);
  cancelled.abort();
  await assert.rejects(waiting);
});
