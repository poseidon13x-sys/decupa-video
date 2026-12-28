/* Salva somente depois da prova viva A/B/C. */
(function(){
    if(!app.project||!app.project.path){return"ERRO projeto sem caminho";}
    try{app.project.save();}catch(e){return"ERRO salvar: "+e;}
    return"OK salvo "+String(app.project.path||"");
})();
