/* Cria uma sequência-base de três trims sem alterar os arquivos de origem. */
(function(){
    function ler(path){var f=new File(path);if(!f.exists){throw new Error("fonte_ausente "+path);}f.encoding="UTF-8";f.open("r");var s=f.read();f.close();return eval("("+s+")");}
    function seqNome(n){for(var i=0;i<app.project.sequences.numSequences;i++){if(String(app.project.sequences[i].name||"")===n){return app.project.sequences[i];}}return null;}
    function acharItem(item,path){if(!item){return null;}var p="";try{p=String(item.getMediaPath()||"").replace(/\\/g,"/").toLowerCase();}catch(e){}if(p===String(path).replace(/\\/g,"/").toLowerCase()){return item;}if(item.children){for(var i=0;i<item.children.numItems;i++){var a=acharItem(item.children[i],path);if(a){return a;}}}return null;}
    function binTeste(){var root=app.project.rootItem;for(var i=0;i<root.children.numItems;i++){var c=root.children[i];if(String(c.name||"")==="COR ABC TESTES"){return c;}}return root.createBin("COR ABC TESTES");}
    if(!app.project){return"ERRO sem projeto";}var arq=String($.global.COR_ABC_SOURCE||"");if(!arq){return"ERRO COR_ABC_SOURCE vazio";}var d;try{d=ler(arq);}catch(eL){return"ERRO "+eL;}
    if(seqNome(d.name)){return"ERRO sequencia_ja_existe "+d.name;}var bin=binTeste(),itens=[],orig=[];
    for(var c=0;c<d.clips.length;c++){var x=d.clips[c],it=acharItem(app.project.rootItem,x.media);if(!it){var ok=app.project.importFiles([x.media],true,bin,false);if(!ok){return"ERRO importacao "+x.media;}it=acharItem(app.project.rootItem,x.media);}if(!it){return"ERRO item_nao_encontrado "+x.media;}var pin=null,pout=null;try{pin=it.getInPoint();pout=it.getOutPoint();}catch(eP){}orig.push({item:it,pin:pin,pout:pout});try{it.setInPoint(Number(x.inSeconds),4);it.setOutPoint(Number(x.outSeconds),4);}catch(eT){return"ERRO trim "+x.media+" "+eT;}itens.push(it);}
    var nova=null;try{nova=app.project.createNewSequenceFromClips(String(d.name),itens,bin);}catch(eC){return"ERRO criar sequencia "+eC;}
    for(var r=0;r<orig.length;r++){try{orig[r].item.setInPoint(orig[r].pin,4);orig[r].item.setOutPoint(orig[r].pout,4);}catch(eR){}}
    if(!nova){nova=seqNome(d.name);}if(!nova){return"ERRO sequencia_nao_apareceu";}try{app.project.openSequence(String(nova.sequenceID||""));}catch(eO){}
    return"OK nome="+String(nova.name||d.name)+" id="+String(nova.sequenceID||"")+" clips="+String(itens.length);
})();
