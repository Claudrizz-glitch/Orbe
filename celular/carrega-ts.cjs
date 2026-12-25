const ts = require('typescript');
module.exports = function (fonte) {
  return ts.transpileModule(fonte, { fileName: this.resourcePath, compilerOptions: { target: ts.ScriptTarget.ES2022, module: ts.ModuleKind.ESNext, jsx: ts.JsxEmit.ReactJSX, isolatedModules: true, verbatimModuleSyntax: false } }).outputText;
};
