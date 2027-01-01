import test from "node:test";
import assert from "node:assert/strict";
import { isRunnable, livePage } from "../lib/client/live-page";

test("pages and games can run, ordinary code cannot", () => {
  assert.ok(isRunnable("html", "<button>hi</button>"));
  assert.ok(isRunnable("code", "<!DOCTYPE html><html></html>"));
  assert.ok(!isRunnable("python", "print(1)"));
  assert.ok(!isRunnable("jsx", "<html></html>"));
});

test("the doctype stays first and storage is available", () => {
  const page = livePage("<!DOCTYPE html><html><head></head><body></body></html>");
  assert.ok(page.startsWith("<!DOCTYPE html>"));
  assert.ok(page.indexOf("localStorage") > page.indexOf("<head>"));
});
