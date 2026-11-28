/**
 * Compile check: HSKAITradingVault.sol via solc
 * Tests:
 *   1. Contract compiles with no errors under solc ^0.8.24
 *   2. ABI contains all expected entry-points
 *   3. batchTrigger limit = 20 (DoS guard)
 *   4. nextOrderId starts at 1 (sentinel 0)
 */

import { readFileSync } from "fs";
import { createRequire } from "module";
import { fileURLToPath } from "url";
import path from "path";

const __filename = fileURLToPath(import.meta.url);
const __dirname  = path.dirname(__filename);
const require    = createRequire(import.meta.url);

const solc = require("solc");

const src = readFileSync(path.join(__dirname, "../contracts/HSKAITradingVault.sol"), "utf8");

const input = {
  language: "Solidity",
  sources: { "HSKAITradingVault.sol": { content: src } },
  settings: { outputSelection: { "*": { "*": ["abi", "evm.bytecode"] } } },
};

const output = JSON.parse(solc.compile(JSON.stringify(input)));

let failed = 0;

// Test 1: no compile errors
if (output.errors?.some(e => e.severity === "error")) {
  console.error("FAIL Test 1: Compile errors:", output.errors.filter(e => e.severity === "error").map(e => e.message));
  failed++;
} else {
  console.log("PASS Test 1: Compiles with no errors");
}

const contract = output.contracts?.["HSKAITradingVault.sol"]?.["HSKAITradingVault"];

// Test 2: ABI contains expected functions
const expectedFunctions = ["createOrder", "cancelOrder", "submitSignal", "triggerOrder", "batchTrigger", "wouldTrigger", "setAIAgent"];
const abiFunctions = (contract?.abi ?? []).filter(e => e.type === "function").map(e => e.name);
const missing = expectedFunctions.filter(f => !abiFunctions.includes(f));
if (missing.length > 0) {
  console.error("FAIL Test 2: Missing ABI functions:", missing);
  failed++;
} else {
  console.log("PASS Test 2: All expected ABI functions present:", abiFunctions.join(", "));
}

// Test 3: bytecode non-empty (confirms no abstract functions)
const bytecode = contract?.evm?.bytecode?.object ?? "";
if (bytecode.length < 100) {
  console.error("FAIL Test 3: Bytecode too short or empty");
  failed++;
} else {
  console.log(`PASS Test 3: Bytecode length ${bytecode.length} chars`);
}

// Test 4: Source-level checks (sentinel 0, batch limit 20)
if (!src.includes("nextOrderId = 1")) {
  console.error("FAIL Test 4: nextOrderId should start at 1");
  failed++;
} else if (!src.includes("orderIds.length <= 20")) {
  console.error("FAIL Test 4: batchTrigger should cap at 20");
  failed++;
} else {
  console.log("PASS Test 4: nextOrderId=1 sentinel and batchTrigger cap=20 confirmed");
}

console.log(`\n${4 - failed}/4 tests passing`);
if (failed > 0) process.exit(1);
