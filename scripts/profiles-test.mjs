// 配置 rules that protect the user's work: nothing is overwritten or lost by
// accident, and a bad file cannot get in.
import test from "node:test";
import assert from "node:assert/strict";
import {
  copyProfile, renameProfile, deleteProfile, setKey, setDimLevel, exportProfile, importProfile,
} from "../src/profiles.js";
import { keepDeleted } from "../src/store.js";
import { mkdtempSync, readFileSync, readdirSync, rmSync } from "node:fs";
import os from "node:os";
import path from "node:path";

const blank = () => ({ dimLevel: 0.4, functionRow: Array(16).fill(null), sideKeys: Array(8).fill(null) });
const fresh = () => ({ activeProfile: "預設", profiles: { 預設: blank() } });

test("a copy is independent of the 配置 it came from", () => {
  const s = fresh();
  copyProfile(s, "預設", "週日");
  setKey(s, "週日", "functionRow", 0, { type: "buttonPage", page: 3 });
  assert.equal(s.profiles.預設.functionRow[0], null);
  assert.equal(s.activeProfile, "週日");
});

test("a name already in use is refused, so no 配置 is overwritten", () => {
  const s = fresh();
  copyProfile(s, "預設", "週日");
  assert.throws(() => copyProfile(s, "預設", " 週日 "), /已經有/);
  assert.throws(() => renameProfile(s, "預設", "週日"), /已經有/);
  assert.throws(() => copyProfile(s, "預設", "   "), /不可空白/);
});

test("the last 配置 cannot be deleted", () => {
  const s = fresh();
  assert.throws(() => deleteProfile(s, "預設"), /至少/);
  copyProfile(s, "預設", "週日");
  deleteProfile(s, "週日");
  assert.equal(s.activeProfile, "預設"); // falls back to one that still exists
});

test("renaming keeps the 配置 in use and in place", () => {
  const s = fresh();
  copyProfile(s, "預設", "B");
  renameProfile(s, "預設", "A");
  assert.deepEqual(Object.keys(s.profiles), ["A", "B"]);
  renameProfile(s, "B", "C");
  assert.equal(s.activeProfile, "C");
});

test("export then import gives the same 配置 back under a new name", () => {
  const s = fresh();
  setKey(s, "預設", "sideKeys", 2, { type: "command", name: "煙機", command: "Go Macro 5", color: "#00ff00" });
  setDimLevel(s, "預設", 0.25);
  const text = exportProfile(s, "預設");
  assert.equal(importProfile(s, text), "預設 2");
  assert.deepEqual(s.profiles["預設 2"], s.profiles.預設);
  assert.equal(s.profiles.預設.sideKeys[2].color, "#00FF00");
});

test("an export file carries no login", () => {
  const s = { ...fresh(), login: { username: "u", password: "secret" }, pageBinding: true };
  const text = exportProfile(s, "預設");
  assert.ok(!text.includes("secret") && !text.includes("pageBinding"));
});

test("files that are not a valid 配置 are refused and change nothing", () => {
  const s = fresh();
  const wrap = (profile) => JSON.stringify({ format: "ma2-apcmini-配置", version: 1, name: "x", profile });
  assert.throws(() => importProfile(s, "not json"), /JSON/);
  assert.throws(() => importProfile(s, "{}"), /不是 MA2 APC/);
  assert.throws(() => importProfile(s, wrap({ ...blank(), functionRow: [] })), /功能列/);
  assert.throws(() => importProfile(s, wrap({ ...blank(), dimLevel: 5 })), /暗階/);
  const badKey = blank();
  badKey.sideKeys[0] = { type: "buttonPage", page: 0 };
  assert.throws(() => importProfile(s, wrap(badKey)), /頁碼/);
  assert.deepEqual(Object.keys(s.profiles), ["預設"]);
});

test("a deleted 配置 can be imported again from its backup, and only the newest ten are kept", () => {
  const dir = mkdtempSync(path.join(os.tmpdir(), "ma2apc-"));
  try {
    const s = fresh();
    copyProfile(s, "預設", "週日: 晚場");
    setKey(s, "週日: 晚場", "functionRow", 0, { type: "buttonPage", page: 3 });
    const file = keepDeleted(dir, "週日: 晚場", exportProfile(s, "週日: 晚場"), new Date(2026, 0, 1, 0, 0, 30));
    deleteProfile(s, "週日: 晚場");
    importProfile(s, readFileSync(file, "utf8"));
    assert.deepEqual(s.profiles["週日: 晚場"].functionRow[0], { type: "buttonPage", page: 3 });
    for (let i = 0; i < 12; i++) keepDeleted(dir, "舊", "{}", new Date(2025, 0, 1, 0, 0, i));
    const left = readdirSync(dir);
    assert.equal(left.length, 10);
    assert.ok(left.includes(path.basename(file)), "the newest backup must survive the clean-up");
  } finally {
    rmSync(dir, { recursive: true, force: true });
  }
});
