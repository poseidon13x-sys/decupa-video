/* Coleta segura do Equilibrador A/B/C. ExtendScript ES3. */
(function () {
    function esc(s) { return String(s || "").replace(/\\/g, "\\\\").replace(/\"/g, "\\\"").replace(/\r/g, "\\r").replace(/\n/g, "\\n"); }
    function json(v) {
        if (v === null || typeof v === "undefined") { return "null"; }
        if (typeof v === "number" || typeof v === "boolean") { return String(v); }
        if (typeof v === "string") { return "\"" + esc(v) + "\""; }
        if (v instanceof Array) { var a=[]; for(var i=0;i<v.length;i++){a.push(json(v[i]));} return "["+a.join(",")+"]"; }
        var p=[]; for(var k in v){if(v.hasOwnProperty(k)){p.push("\""+esc(k)+"\":"+json(v[k]));}} return "{"+p.join(",")+"}";
    }
    if (typeof JSON === "undefined") { JSON = {}; }
    JSON.stringify = JSON.stringify || json;
    function ticks(x) { try { return String(x.ticks || "0"); } catch(e) { return "0"; } }
    function segundos(x) { try { return Number(x.seconds || 0); } catch(e) { return 0; } }
    function getMediaPath(pi) { try { return String(pi && pi.getMediaPath ? pi.getMediaPath() : ""); } catch(e) { return ""; } }
    function componentes(cl) {
        var out=[], cs=cl.components;
        for(var i=0;cs && i<cs.numItems;i++){var c=cs[i];out.push({matchName:String(c.matchName||""),displayName:String(c.displayName||"")});}
        return out;
    }
    function ehAjuste(cl, media) {
        var n=String(cl.name||"").toLowerCase();
        var p=""; try { p=String(cl.projectItem.name||"").toLowerCase(); } catch(e) {}
        return !media || n.indexOf("camada de ajuste")>=0 || p.indexOf("camada de ajuste")>=0;
    }
    function escrever(path, data) { var f=new File(path); if(f.parent&&!f.parent.exists){f.parent.create();} f.encoding="UTF-8"; if(!f.open("w")){throw new Error("nao_abriu_saida");} f.write(JSON.stringify(data)); f.close(); }
    if(!app.project||!app.project.activeSequence){return "ERRO sem sequencia ativa";}
    var seq=app.project.activeSequence, clips=[], ignorados=0;
    for(var t=0;t<seq.videoTracks.numTracks;t++){
        var tr=seq.videoTracks[t];
        for(var c=0;c<tr.clips.numItems;c++){
            var cl=tr.clips[c], pi=cl.projectItem, media=getMediaPath(pi);
            if(!pi||ehAjuste(cl,media)){ignorados++;continue;}
            clips.push({id:"v"+t+"c"+c,track:t,index:c,nome:String(cl.name||""),media:media,
                inicioTimeline:ticks(cl.start),fimTimeline:ticks(cl.end),inTicks:ticks(cl.inPoint),outTicks:ticks(cl.outPoint),
                inSeconds:segundos(cl.inPoint),outSeconds:segundos(cl.outPoint),sequenceID:String(seq.sequenceID||""),
                componentes:componentes(cl),ajuste:false});
        }
    }
    var out=String($.global.COR_ABC_MANIFEST||"C:/tmp/DECUPA-VIDEO-EQUILIBRADOR-ABC/data/cor_abc/manifest.json");
    var dado={schema:1,projeto:String(app.project.path||""),sequencia:{id:String(seq.sequenceID||""),nome:String(seq.name||"")},clips:clips,ignorados:ignorados};
    try{escrever(out,dado);}catch(eW){return "ERRO escrever manifest: "+eW;}
    return "OK "+JSON.stringify({arquivo:out,sequenceID:dado.sequencia.id,nome:dado.sequencia.nome,clips:clips.length,ignorados:ignorados});
})();
