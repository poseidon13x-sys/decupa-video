/* DECUPA.VIDEO v4 — projeto-autosave.js
   Honestidade: o Premiere guarda cópias automáticas do projeto numa pasta
   própria. Depois de um travamento é comum o editor reabrir "o projeto" de
   DENTRO dessa pasta sem perceber — e aí tudo o que ele fizer vai pra uma
   cópia descartável, que o próprio Premiere pode sobrescrever sozinho.
   Este módulo é PURO: recebe o caminho do projeto (o mesmo que a ponte já
   ancorou) e diz se ele está numa pasta de cópias automáticas.
   Regras da casa:
   • tolerante ao idioma do Premiere (o nome da pasta muda em cada língua);
   • tolerante a barra invertida e a maiúsculas;
   • CALADO quando não dá pra saber (sem caminho = sem aviso, nunca alarme
     falso: projeto não salvo não é projeto na pasta de cópias). */
(function () {
  "use strict";
  var VIBE = window.VIBE = window.VIBE || {};

  // Fim do nome da pasta que o Premiere cria, por idioma. Casa com o nome
  // inteiro ("Auto-Save") ou com o fim dele ("Adobe Premiere Pro Auto-Save").
  var MARCAS = [
    "auto-save", "auto save", "autosave",
    "salvamento automático", "salvamento automatico",
    "recuperação automática", "recuperacao automatica",
    "récupération automatique", "recuperation automatique",
    "guardado automático", "guardado automatico",
    "salvataggio automatico",
    "automatisches speichern",
    "automatisch opslaan",
    "自動保存", "自动保存", "자동 저장", "автосохранение"
  ];

  var AVISO = "Este projeto está na pasta de cópias automáticas do Premiere. " +
    "O que você fizer aqui pode se perder. Salve em outro lugar " +
    "(Arquivo > Salvar como) antes de trabalhar.";

  function normalizar(txt) {
    return String(txt == null ? "" : txt)
      .replace(/[\s_]+/g, " ")
      .replace(/^\s+|\s+$/g, "")
      .toLowerCase();
  }

  // Só as PASTAS: o último pedaço é o arquivo, e um projeto chamado
  // "auto-save.prproj" numa pasta comum não é cópia automática de nada.
  function pastasDoCaminho(caminho) {
    var bruto = String(caminho == null ? "" : caminho).replace(/\\/g, "/").split("/");
    var out = [];
    for (var i = 0; i < bruto.length - 1; i++) {
      if (bruto[i]) { out.push(bruto[i]); }
    }
    return out;
  }

  // A marca tem que FECHAR o nome da pasta (o nome inteiro ou o fim dele,
  // depois de espaço/hífen). "auto-salvamento-do-cliente" não bate com nada.
  function pastaDeAutoSave(nome) {
    var n = normalizar(nome);
    if (!n) { return false; }
    for (var i = 0; i < MARCAS.length; i++) {
      var m = MARCAS[i];
      if (n === m) { return true; }
      if (n.length > m.length && n.slice(n.length - m.length) === m) {
        var antes = n.charAt(n.length - m.length - 1);
        if (antes === " " || antes === "-") { return true; }
      }
    }
    return false;
  }

  function naPastaDeAutoSave(caminho) {
    var pastas = pastasDoCaminho(caminho);
    for (var i = 0; i < pastas.length; i++) {
      if (pastaDeAutoSave(pastas[i])) { return true; }
    }
    return false;
  }

  VIBE.projetoAutoSave = {
    naPastaDeAutoSave: naPastaDeAutoSave,
    pastaDeAutoSave: pastaDeAutoSave,
    AVISO: AVISO
  };
})();
