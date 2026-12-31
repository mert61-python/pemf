// Author: mertaygn, cglrgrkn
// `TESTKIT_CLOCK=…@test`: saat her testten önce yeniden aynı ana kurulur (ör. gece yarısına 0,3 sn kala).
const set = require("./clockShift.cjs");
if (typeof set === "function") globalThis.beforeEach(set);
