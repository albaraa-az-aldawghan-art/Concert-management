import assert from "node:assert/strict";
import { build } from "esbuild";
import Module from "node:module";

// Real routes and guards. Fake only Firebase and the write service.
const records = new Map();
globalThis.packageWrites = [];
globalThis.fixtureDb = {
  collection: name => ({doc: (id = "audit") => {
    const key = name + "/" + id;
    return {
      get: async () => ({exists: records.has(key), data: () => records.get(key)}),
      create: async data => records.set(key, data),
      update: async data => records.set(key, {...records.get(key), ...data}),
    };
  }}),
};
const result = await build({
  stdin: {resolveDir: process.cwd(), loader: "ts", contents: `
    export { POST } from "@/app/api/packages/route";
    export { PATCH, DELETE } from "@/app/api/packages/[id]/route";
  `},
  bundle: true, write: false, platform: "node", format: "cjs", external: ["firebase-admin/*", "next/*"],
  plugins: [{name: "package-fixture", setup(b) {
    b.onLoad({filter: /firebase-admin\.ts$/}, () => ({contents: `
      export const getAdminAuth=()=>({verifyIdToken: async () => ({uid:"demo"})});
      export const getAdminDb=()=>globalThis.fixtureDb;
    `}));
    b.onLoad({filter: /sales-core\.ts$/}, () => ({contents: `
      export const svcCreatePackage=async()=>globalThis.packageWrites.push("create");
      export const svcUpdatePackage=async()=>globalThis.packageWrites.push("edit");
      export const svcDeletePackage=async()=>globalThis.packageWrites.push("delete");
    `}));
  }}],
});
const filename = process.cwd() + "/scripts/.package-test.cjs";
const compiled = new Module(filename);
compiled.paths = Module._nodeModulePaths(process.cwd());
compiled._compile(result.outputFiles[0].text, filename);
for (const [method, action] of Object.entries({POST:"create", PATCH:"edit", DELETE:"delete"})) {
  for (const grant of ["admin", "view", "create", "edit", "delete", "manage", "concerts"]) {
    const permissions = grant === "concerts" ? {concerts:"manage"} : {packages: ["manage","view"].includes(grant) ? grant : [grant]};
    records.set("users/demo", {role:grant==="admin"?"admin":"custom", customRoleId:"example"});
    records.set("custom_roles/example", {permissions});
    globalThis.packageWrites.length=0;
    const request = new Request("http://localhost/api/packages"+(method==="POST"?"":"/demo"), {
      method, headers:{Authorization:"Bearer TEST"},
      body:method==="DELETE"?undefined:JSON.stringify({name:"باقة تجريبية",items:[{barcode:"TEST",quantity:1}]}),
    });
    const response=await compiled.exports[method](request,{params:Promise.resolve({id:"demo"})});
    const allowed=grant===action||grant==="admin"||grant==="manage";
    assert.equal(response.status, allowed ? 200 : 403, grant+" "+method);
    assert.deepEqual(globalThis.packageWrites, allowed ? [action] : []);
  }
}
console.log("Package routes passed 21 role and action combinations.");
