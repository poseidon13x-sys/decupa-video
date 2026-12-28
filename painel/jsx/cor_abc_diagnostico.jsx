/* Relê as três cópias e prova que a original permaneceu como controle. */
(function(){
    var NOMES=["COR ABC - A TECNICO","COR ABC - B APRENDIDO","COR ABC - C HIBRIDO"];
    var PREF=String($.global.COR_ABC_PREFIX||"COR ABC");
    var ROTULOS=$.global.COR_ABC_ROTULOS||((PREF.indexOf("COR V2")===0)?["A CONSERVADOR","B TONAL","C ADAPTATIVO"]:["A TECNICO","B APRENDIDO","C HIBRIDO"]);
    if(PREF!=="COR ABC"||$.global.COR_ABC_ROTULOS){NOMES=[PREF+" - "+ROTULOS[0],PREF+" - "+ROTULOS[1],PREF+" - "+ROTULOS[2]];}
    function esc(s){return String(s||"").replace(/\\/g,"\\\\").replace(/\"/g,"\\\"");}
    function json(v){if(v===null||typeof v==="undefined"){return"null";}if(typeof v==="number"||typeof v==="boolean"){return String(v);}if(typeof v==="string"){return"\""+esc(v)+"\"";}if(v instanceof Array){var a=[];for(var i=0;i<v.length;i++){a.push(json(v[i]));}return"["+a.join(",")+"]";}var p=[];for(var k in v){if(v.hasOwnProperty(k)){p.push("\""+esc(k)+"\":"+json(v[k]));}}return"{"+p.join(",")+"}";}
    if(typeof JSON==="undefined"){JSON={};}JSON.stringify=JSON.stringify||json;
    function seq(n){for(var i=0;i<app.project.sequences.numSequences;i++){if(String(app.project.sequences[i].name||"")===n){return app.project.sequences[i];}}return null;}
    function ler(s){var clips=0,tocados=0,vals=[];for(var t=0;t<s.videoTracks.numTracks;t++){var tr=s.videoTracks[t];for(var c=0;c<tr.clips.numItems;c++){var cl=tr.clips[c],media="";try{media=String(cl.projectItem.getMediaPath()||"");}catch(eM){}if(!media){continue;}clips++;var cs=cl.components;for(var i=0;cs&&i<cs.numItems;i++){var co=cs[i];if(String(co.matchName||"")==="AE.ADBE Lumetri"){tocados++;var p=co.properties;vals.push({id:"v"+t+"c"+c,temperatura:Number(p[14].getValue()),tonalidade:Number(p[15].getValue()),saturacao:Number(p[16].getValue()),exposicao:Number(p[19].getValue()),contraste:Number(p[20].getValue()),realces:Number(p[21].getValue()),sombras:Number(p[22].getValue()),brancos:Number(p[23].getValue()),pretos:Number(p[24].getValue())});break;}}}}return{clips:clips,ajusteTocado:tocados,valores:vals};}
    var original=app.project.activeSequence,originalIntacta=String(original.name||"").indexOf(PREF+" - ")!==0,out=[];for(var n=0;n<NOMES.length;n++){var s=seq(NOMES[n]);out.push({nome:NOMES[n],existe:!!s,diagnostico:s?ler(s):null});}
    return"OK "+JSON.stringify({original:String(original.name||""),originalIntacta:originalIntacta,copias:out});
})();
