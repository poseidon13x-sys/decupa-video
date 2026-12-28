"use strict";
var fs = require("node:fs");
var path = require("node:path");

fs.readdirSync(__dirname)
  .filter(function (nome) { return /\.test\.js$/.test(nome); })
  .sort()
  .forEach(function (nome) { require(path.join(__dirname, nome)); });
