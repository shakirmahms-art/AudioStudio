const $ = s => document.querySelector(s), $$ = s => [...document.querySelectorAll(s)];
let lang = 0, tab = "tabInfo", S = null, busy = false;
const t = k => TEXT[k] ? TEXT[k][lang] : k;
const C = {gold:"#d9ae4f", teal:"#1fc7a8", azure:"#22b8e0", maroon:"#c4365a", mute:"#8d897f", grid:"#ffffff14"};
const V = {}; // قيم عناصر التحكم (تبقى عند تبديل اللغة أو التبويب)
const fmtSize = b => b < 1024 ? b + " B" : b < 1048576 ? (b/1024).toFixed(1) + " KB" : (b/1048576).toFixed(2) + " MB";
const fmtTime = s => String(Math.floor(s/60)).padStart(2,"0") + ":" + (s%60).toFixed(2).padStart(5,"0");
const num = (v, d=3) => v == null ? "—" : Number(v).toFixed(d);

function toast(msg, err){ const e=$("#toast"); e.textContent=msg; e.className="show"+(err?" err":""); clearTimeout(e.h); e.h=setTimeout(()=>e.className="",err?6000:3500); }
async function api(path, body, raw){
  let r;
  try { r = await fetch(path, {method:"POST", headers:{"X-App":"audio"}, body: raw || JSON.stringify(body||{})}); }
  catch(e){ throw new Error(t("netErr")); }
  if(!r.ok) throw new Error((await r.json()).error);
  return path === "/api/export" ? r : r.json();
}
async function task(fn){
  if(busy) return; busy = true; $("#busy").hidden = false;
  try { await fn(); } catch(e){ toast(e.message, true); }
  busy = false; $("#busy").hidden = true;
}

/* ---------- المشغل والتحليل اللحظي ---------- */
let ctx, chain, analyser, sides, volume, preamp, buffer, origBuffer, source = null, startedAt = 0, offset = 0;
const BANDS = [31.25,62.5,125,250,500,1000,2000,4000,8000,16000];
const eqGains = BANDS.map(()=>0);
function audioInit(){
  if(ctx) return;
  ctx = new AudioContext();
  preamp = ctx.createGain(); analyser = ctx.createAnalyser(); volume = ctx.createGain();
  analyser.fftSize = 4096; analyser.smoothingTimeConstant = .75;
  chain = BANDS.map(f => { const n = ctx.createBiquadFilter(); n.type="peaking"; n.frequency.value=Math.min(f, ctx.sampleRate/2*.99); n.Q.value=1.41; return n; });
  [preamp, ...chain, analyser, volume, ctx.destination].reduce((a,b)=>(a.connect(b), b));
  // فصل القناتين للمؤشرات (ملف Mono يظهر بالقناتين)
  const up = ctx.createGain(); up.channelCount = 2; up.channelCountMode = "explicit";
  const split = ctx.createChannelSplitter(2); chain.at(-1).connect(up); up.connect(split);
  sides = [0,1].map(i => { const a = ctx.createAnalyser(); a.fftSize = 4096; a.smoothingTimeConstant = .75; split.connect(a, i); return a; });
  syncEq();
}
function syncEq(){
  if(!ctx) return;
  // الحزم التي فوق نايكويست للملف لا تُطبق، مطابقة لمعالجة البايثون
  chain.forEach((n,i)=> n.gain.value = S && BANDS[i] >= S.current.sample_rate/2 ? 0 : eqGains[i]);
  preamp.gain.value = 10 ** ((V.preamp||0)/20); volume.gain.value = +$("#volume").value;
}
const active = () => $("#ab").checked ? origBuffer : buffer;
const duration = () => active() ? active().duration : 0;
const position = () => !source ? offset : $("#loop").checked ? (ctx.currentTime-startedAt) % duration() : Math.min(ctx.currentTime-startedAt, duration());
function halt(){ if(source){ source.onended=null; source.stop(); source=null; } $("#play").textContent="▶"; }
function play(){
  if(!active()) return; audioInit(); ctx.resume();
  if(offset >= duration()-.02) offset = 0;
  source = ctx.createBufferSource(); source.buffer = active(); source.loop = $("#loop").checked;
  source.connect(preamp); source.start(0, offset); startedAt = ctx.currentTime - offset;
  source.onended = ()=>{ source=null; offset=0; $("#play").textContent="▶"; };
  $("#play").textContent="❚❚"; syncEq();
}
function pause(){ offset = position(); halt(); }
function seek(s){ const was=!!source; halt(); offset=Math.max(0,Math.min(s,duration())); if(was) play(); }
async function decode(original){
  const r = await fetch("/api/audio?v="+S.version+(original?"&original=1":""));
  return ctx.decodeAudioData(await r.arrayBuffer());
}
async function setState(s, fresh){
  halt(); const keep = fresh ? 0 : offset; S = s; audioInit();
  buffer = await decode(false); if(fresh || !origBuffer) origBuffer = await decode(true);
  offset = Math.min(keep, buffer.duration); if(fresh){ features = null; $("#ab").checked=false; }
  features = null; quant = null; render();
}

/* ---------- الرسم ---------- */
function setup(cv){
  const r = devicePixelRatio||1, w = cv.clientWidth, h = +(cv.dataset.h || (cv.dataset.h = cv.getAttribute("height")));
  if(cv.width !== Math.round(w*r) || cv.height !== Math.round(h*r)){ cv.width=w*r; cv.height=h*r; cv.style.height=h+"px"; }
  const g = cv.getContext("2d"); g.setTransform(r,0,0,r,0,0); g.clearRect(0,0,w,h); return [g,w,h];
}
function plot(cv, series, o={}){
  const [g,w,h] = setup(cv), L=48, B=18, T=8, W=w-L-8, H=h-B-T;
  const all = series.flatMap(s=>s.y);
  let lo = o.min ?? all.reduce((a,b)=>Math.min(a,b), Infinity), hi = o.max ?? all.reduce((a,b)=>Math.max(a,b), -Infinity);
  if(hi - lo < 1e-9){ hi += 1e-3; lo -= 1e-3; }
  const x0=o.x0??0, x1=o.x1??1;
  const X = v => L + W * (o.log ? Math.log(v/x0)/Math.log(x1/x0) : (v-x0)/((x1-x0)||1));
  const Y = v => T + H*(1-(Math.max(lo,Math.min(hi,v))-lo)/(hi-lo));
  g.font="10px Consolas,monospace"; g.fillStyle=C.mute; g.strokeStyle=C.grid; g.lineWidth=1;
  for(let i=0;i<=4;i++){ const v=lo+(hi-lo)*i/4, y=Y(v); g.beginPath(); g.moveTo(L,y); g.lineTo(w-8,y); g.stroke(); g.textAlign="right"; g.fillText(Math.abs(v)>=100?v.toFixed(0):Number(v.toPrecision(2)), L-5, y+3); }
  const ticks = o.log ? [20,50,100,200,500,1000,2000,5000,10000,20000,50000].filter(v=>v>=x0&&v<=x1) : [0,1,2,3,4,5].map(i=>x0+(x1-x0)*i/5);
  g.textAlign="center"; ticks.forEach(v=>{ g.beginPath(); g.moveTo(X(v),T); g.lineTo(X(v),T+H); g.stroke(); g.fillText(o.log?(v>=1000?v/1000+"k":v):Number(v.toFixed(x1-x0<1?4:1)), Math.min(X(v),w-18), h-5); });
  g.fillStyle=C.mute; g.textAlign="right"; if(o.unit) g.fillText(o.unit, w-10, T+10);
  series.forEach(s=>{
    const n=s.y.length, xs = i => s.x ? s.x[i] : x0+(x1-x0)*i/Math.max(1,n-1);
    g.strokeStyle=g.fillStyle=s.color; g.lineWidth=1.6; g.beginPath(); let first=true, py;
    for(let i=0;i<n;i++){ if(o.log && xs(i)<x0) continue; const px=X(xs(i)), y=Y(s.y[i]);
      if(first){g.moveTo(px,y); first=false;} else { if(s.step) g.lineTo(px,py); g.lineTo(px,y);} py=y; }
    g.stroke();
    if(s.dots) s.y.forEach((v,i)=>{ g.beginPath(); g.arc(X(xs(i)),Y(v),2.4,0,7); g.fill(); });
  });
}
function drawWave(){
  if(!S) return; const [g,w,h]=setup($("#wave")), d=S.wave, p = duration()? position()/duration() : 0;
  d.forEach(([a,b],i)=>{ const x=i/d.length*w; g.fillStyle = i/d.length < p ? C.gold : C.teal; g.fillRect(x, h/2 - b*h/2*.95, Math.max(1,w/d.length-.3), Math.max(1,(b-a)*h/2*.95)); });
  g.fillStyle=C.maroon; g.fillRect(p*w-1,0,2,h);
}
const peaks = [];
function bars(cv, an=analyser, tag=""){
  const [g,w,h]=setup(cv), n=cv.id==="eqViz"?64:36, data=new Uint8Array(an?an.frequencyBinCount:1);
  if(an) an.getByteFrequencyData(data);
  const ny = ctx? ctx.sampleRate/2 : 22050, top=Math.min(20000,ny), p = peaks[cv.id] || (peaks[cv.id]=Array(n).fill(0));
  const grad=g.createLinearGradient(0,h,0,0); grad.addColorStop(0,"#7d1630"); grad.addColorStop(.4,C.gold); grad.addColorStop(.75,C.teal); grad.addColorStop(1,C.azure);
  for(let i=0;i<n;i++){
    const a=Math.floor(30*(top/30)**(i/n)/ny*data.length), b=Math.max(a+1,Math.floor(30*(top/30)**((i+1)/n)/ny*data.length));
    let m=0; for(let k=a;k<b&&k<data.length;k++) m=Math.max(m,data[k]);
    const v=m/255*(h-18); p[i]=Math.max(v,p[i]-1.2);
    g.fillStyle=grad; g.fillRect(i*w/n+1,h-14-v,w/n-2,v+1); g.fillStyle="#f6dc92"; g.fillRect(i*w/n+1,h-16-p[i],w/n-2,2);
  }
  g.fillStyle=C.gold; g.font="bold 12px Consolas"; g.textAlign="left"; g.fillText(tag,6,13);
  g.fillStyle=C.mute; g.font="10px Consolas"; g.textAlign="center";
  [100,500,1000,5000,10000].filter(f=>f<top).forEach(f=>g.fillText(f>=1000?f/1000+"kHz":f+"Hz", Math.log(f/30)/Math.log(top/30)*w, h-3));
}
let lastMeter = 0;
function scope(cv, d, color, tag){
  const [g,w,h]=setup(cv), N=1024;
  g.strokeStyle=C.grid; g.beginPath(); g.moveTo(0,h/2); g.lineTo(w,h/2); g.stroke();
  g.strokeStyle=color; g.lineWidth=1.5; g.beginPath();
  for(let i=0;i<N;i++){ const y=h/2-Math.max(-1,Math.min(1,d[i]))*h/2*.95; i?g.lineTo(i/N*w,y):g.moveTo(0,y); } g.stroke();
  g.fillStyle=C.gold; g.font="bold 12px Consolas"; g.fillText(tag,6,13);
  g.fillStyle=C.mute; g.font="10px Consolas"; g.fillText((N/ctx.sampleRate*1000).toFixed(1)+" ms",6,h-5);
}
function frame(now){
  requestAnimationFrame(frame);
  if($("#app").hidden || !S) return;
  const waves = sides.map(an => { const d = new Float32Array(an.fftSize); an.getFloatTimeDomainData(d); return d; });
  waves.forEach((d,i)=>scope($(i?"#scopeR":"#scopeL"), d, i?C.maroon:C.azure, i?"R":"L"));
  bars($("#liveL"), sides[0], "L"); bars($("#liveR"), sides[1], "R"); if($("#eqViz")) bars($("#eqViz"));
  drawWave(); $("#clock").textContent = fmtTime(position())+" / "+fmtTime(duration());
  if(now - lastMeter > 120){
    lastMeter = now; let pk=0;
    const dbs = waves.map(d => { let sq=0; d.forEach(v=>{ pk=Math.max(pk,Math.abs(v)); sq+=v*v; }); const r=Math.sqrt(sq/d.length); return r>1e-6 ? 20*Math.log10(r) : -120; });
    const db = Math.max(...dbs), f=new Float32Array(analyser.frequencyBinCount); analyser.getFloatFrequencyData(f);
    let best=1; for(let i=2;i<f.length;i++) if(f[i]>f[best]) best=i;
    meters([[t("time"),fmtTime(position())],[t("amp"),pk.toFixed(3)],[t("level"),db.toFixed(1)+" dB"],[t("freq"),(source? (best*ctx.sampleRate/analyser.fftSize):S.stats.dominant).toFixed(0)+" Hz"],[t("sr"),S.current.sample_rate+" Hz"],[t("bits"),S.file.bits? S.file.bits+" bit" : t("compressed")]]);
    dbs.forEach((v,i)=>{ const n=i?"R":"L"; $("#level"+n).style.width=Math.max(0,Math.min(100,(v+60)/60*100))+"%"; $("#db"+n).textContent=v.toFixed(1)+" dB"; });
  }
}
const stats = list => list.map(([k,v])=>`<div class="stat"><small>${k}</small><b></b></div>`).join("");
function fill(el, list){ el.innerHTML=stats(list); el.querySelectorAll("b").forEach((b,i)=>b.textContent=list[i][1]); }
const meters = list => fill($("#meters"), list);

/* ---------- عناصر التحكم ---------- */
function slider(id,label,min,max,step,def,unit=""){
  if(V[id]===undefined) V[id]=def; V[id]=Math.max(min,Math.min(max,V[id]));
  return `<div class="field"><label><span>${t(label)}</span><output>${V[id]} ${unit}</output></label><input type="range" data-v="${id}" data-u="${unit}" min="${min}" max="${max}" step="${step}" value="${V[id]}"></div>`;
}
function select(id,label,opts,def){
  if(V[id]===undefined) V[id]=def;
  return `<div class="field"><label><span>${t(label)}</span></label><select data-v="${id}">${opts.map(([v,n])=>`<option value="${v}" ${String(V[id])===String(v)?"selected":""}>${n}</option>`).join("")}</select></div>`;
}
function check(id,label,def){ if(V[id]===undefined) V[id]=def; return `<label class="check"><input type="checkbox" data-v="${id}" ${V[id]?"checked":""}><span>${t(label)}</span></label>`; }
const card = (title, hint, inner) => `<div class="card"><h2>${t(title)}</h2>${hint?`<p class="hint">${t(hint)}</p>`:`<br>`}${inner}</div>`;
const button = (act,label,color="gold") => `<button class="btn ${color}" data-act="${act}">${t(label)}</button>`;
const controls = (...a) => `<div class="controls">${a.join("")}</div>`;
const canvas = (id,h,label) => `${label?`<h3 style="margin-top:14px">${t(label)}</h3>`:""}<canvas id="${id}" height="${h}"></canvas>`;

/* ---------- التبويبات ---------- */
let features = null, quant = null, exportInfo = null;
const PRESETS = {flat:[0,0,0,0,0,0,0,0,0,0],bass:[9,8,6,3,0,0,0,0,0,0],treble:[0,0,0,0,0,1,3,6,8,9],vocal:[-6,-4,-2,1,4,5,4,2,-1,-3],rock:[6,4,2,-1,-2,0,2,4,5,5]};
const TABS = {
tabInfo(){ return card("infoTitle",null,`<div id="info" class="stats"></div>${canvas("spec",220,"wholeSpec")}${canvas("gram",220,"spectrogram")}`); },
tabDigital(){
  const sr=S.current.sample_rate;
  return card("quantTitle","quantHint",controls(slider("bits","nbits",1,24,1,4,"bit"),slider("qat","at",0,+S.current.duration.toFixed(2),0.01,+Math.min(1.25,S.current.duration/2).toFixed(2),"s"))+
     `<div class="row">${button("quantize","applyQuant")}${check("dither","dither",false)}</div>${canvas("qplot",210,"plotQ")}${canvas("eplot",140,"plotE")}<br><div id="qstats" class="stats"></div>`)
  + card("sampTitle","sampHint",controls(select("newSr","newSr",[2000,4000,8000,11025,16000,22050,32000,44100,48000,96000].map(v=>[v,v+" Hz"]),8000))+`<div class="row">${button("resample","applySamp","teal")}${check("aa","aa",true)}</div>`)
  + card("subTitle","subHint",controls(slider("factor","factor",2,Math.max(2,Math.min(32,Math.floor(sr/1000))),1,4,"×"))+`<div class="row">${button("subsample","applySub","azure")}${check("aa2","aa",false)}</div>`);
},
tabFilter(){
  const ny=Math.floor(S.current.sample_rate/2*.98), k=V.ftype||"lowpass";
  const hint={lowpass:"lpHint",highpass:"hpHint",bandpass:"bpHint",bandstop:"bsHint",notch:"ntHint"}[k];
  const f=[select("ftype","ftype",["lowpass","highpass","bandpass","bandstop","notch"].map(v=>[v,t(v)]),"lowpass")];
  if(["highpass","bandpass","bandstop"].includes(k)) f.push(slider("low","lowF",20,ny,10,300,"Hz"));
  if(["lowpass","bandpass","bandstop"].includes(k)) f.push(slider("high","highF",20,ny,10,3000,"Hz"));
  if(k==="notch") f.push(slider("nfreq","centerF",20,Math.min(ny,8000),1,50,"Hz"),slider("q","qf",1,100,1,30));
  else f.push(slider("order","order",1,10,1,4));
  return card("filterTitle",hint,controls(...f)+button("filter","applyFilter")+canvas("resp",230,"resp")+canvas("spec",200,"wholeSpec"));
},
tabNoise(){
  const ns = () => slider("noiseSec","noiseSec",0,2,0.1,0,"s");
  return card("ssTitle","ssHint",controls(slider("alpha","alpha",0.5,6,0.1,2),slider("beta","beta",0,0.5,0.01,0.02),ns())+button("subtract","apply"))
  + card("wTitle","wHint",controls(slider("smooth","smooth",0.5,0.99,0.01,0.98),slider("wfloor","floor",0,0.5,0.01,0.05),ns())+button("wiener","apply","teal"))
  + card("gTitle","gHint",controls(slider("strength","strength",0,1,0.05,0.8),slider("thresh","thresh",0.5,4,0.1,1.5),ns())+button("gate","apply","azure"))
  + card("nTitle","nHint",controls(select("ntype","ntype",[["white",t("white")],["hum",t("hum")]],"white"),slider("snr","snr",-5,40,1,15,"dB"),slider("humF","humF",40,400,1,50,"Hz"))+button("addnoise","apply","maroon"))
  + `<div class="card">${canvas("gram",220,"spectrogram")}</div>`;
},
tabFeat(){
  const block=(title,keys)=>`<div class="card"><h2>${t(title)}</h2>${keys.map(([k])=>canvas("f_"+k,130,k==="rms"?"frms":k==="peak"?"fpeak":k)).join("")}</div>`;
  return card("featTitle",null,controls(slider("roll","rollPct",50,99,1,85,"%"))+`<div class="row">${button("analyze","extract")}${features?button("csv","csv","teal"):""}</div><br><div id="fstats" class="stats"></div>`)
  + (features? block("timeDom",[["zcr"],["rms"],["peak"]])+block("freqDom",[["centroid"],["flux"],["rolloff"]]) : "");
},
tabEq(){
  const sliders = BANDS.map((f,i)=>`<div class="band"><output>${eqGains[i]}</output><input type="range" data-band="${i}" min="-12" max="12" step="0.5" value="${eqGains[i]}" ${f>=S.current.sample_rate/2?"disabled":""}><small>${f>=1000?f/1000+"k":Math.round(f)}</small></div>`).join("");
  return card("eqTitle","eqHint",controls(select("preset","preset",Object.keys(PRESETS).map(k=>[k,t(k)]),"flat"),slider("preamp","preamp",-12,12,0.5,0,"dB"))+`<div id="eq">${sliders}</div><div class="row">${button("eq","eqApply")}${button("eqzero","eqZero","maroon")}</div>`+canvas("eqCurve",160,"resp")+canvas("eqViz",200,"liveSpec"));
},
tabDolby(){
  const block=(title,hint,inner,act,color)=>card(title,hint,controls(...inner)+button(act,"apply",color));
  return `<div class="note">${t("dNote")}</div>`
  + card("dModes","dModesHint",`<div class="row">${button("movie","movie")}${button("music","music","teal")}${button("voice","voiceMode","azure")}</div>`)
  + block("virtTitle","virtHint",[slider("virt","power",0,1,0.05,0.6)],"virtualizer")
  + block("wideTitle","wideHint",[slider("width","width",0,3,0.1,1.5,"×")],"widener","teal")
  + block("dlgTitle","dlgHint",[slider("dlg","gain",0,12,0.5,6,"dB")],"dialogue","azure")
  + block("bassTitle","bassHint",[slider("bamt","power",0,1.5,0.05,0.6),slider("bcut","highF",60,200,5,110,"Hz")],"bass","maroon")
  + block("lvlTitle","lvlHint",[slider("ltar","lvlTarget",-30,-10,1,-18,"dB"),slider("lamt","power",0,1,0.05,0.8)],"leveler")
  + block("nightTitle","nightHint",[slider("namt","power",0,1,0.05,0.7)],"night","teal")
  + block("hissTitle","hissHint",[slider("hdep","depth",0,24,1,10,"dB"),slider("hth","thresh",-70,-25,1,-45,"dB")],"hiss","azure")
  + card("dExp","dExpHint",`<div class="row">${button("goExport","tabExport","gold")}</div>`);
},
tabEnh(){
  return card("ampTitle",null,controls(slider("gain","gain",-30,30,0.5,3,"dB"))+button("amplify","apply"))
  + card("normTitle",null,controls(slider("target","target",-24,0,0.5,-1,"dB"))+button("normalize","apply","teal"))
  + card("fadeTitle",null,controls(slider("fin","fin",0,10,0.1,1,"s"),slider("fout","fout",0,10,0.1,1,"s"))+button("fade","apply","azure"))
  + card("compTitle",null,controls(slider("cth","thresh",-50,0,1,-20,"dB"),slider("ratio","ratio",1,20,0.5,4,":1"))+button("compressor","apply","maroon"))
  + card("other",null,`<div class="row">${button("reverse","reverse")}${button("mono","toMono","teal")}</div>`);
},
tabExport(){
  return card("expTitle","expHint",controls(select("fmt","format",[["mp3","MP3"],["aac","AAC (M4A)"],["ogg","OGG Vorbis"],["opus","Opus"],["ac3","Dolby Digital AC-3 (2.0)"],["eac3","Dolby Digital Plus E-AC-3 (2.0)"],["ac3_51","Dolby Digital AC-3 (5.1)"],["eac3_51","Dolby Digital Plus E-AC-3 (5.1)"],["flac","FLAC"],["wav16","WAV 16-bit"],["wav24","WAV 24-bit"],["wav8","WAV 8-bit"]],"mp3"),select("kbps","kbps",[32,48,64,96,128,160,192,256,320,384,448,640].map(v=>[v,v+" kbps"]),128))+`<div class="row">${button("save","save")}${button("download","download","teal")}</div><br><div id="xstats" class="stats"></div>`);
}};

function render(){
  document.documentElement.lang = lang?"en":"ar"; document.documentElement.dir = lang?"ltr":"rtl";
  $$("[data-t]").forEach(e=>e.textContent=t(e.dataset.t)); $$(".langBtn").forEach(b=>b.textContent=lang?"العربية":"English");
  $("#tabs").innerHTML = Object.keys(TABS).map(k=>`<button data-tab="${k}" class="${k===tab?"on":""}">${t(k)}</button>`).join("");
  $("#work").hidden=!S; $("#drop").className="card"+(S?" mini":"");
  $("aside").style.visibility = S?"visible":"hidden";
  $("#undo").disabled=!S||S.index===0; $("#redo").disabled=!S||S.index>=S.history.length-1; $("#reset").disabled=!S||S.index===0;
  if(!S) return;
  $("#fname").textContent=S.file.name;
  $("#history").innerHTML = S.history.map((h,i)=>`<li data-step="${i}" class="${i===S.index?"on":i>S.index?"future":""}">${i+1}. ${t("op_"+h.op)}<small></small></li>`).join("");
  $$("#history small").forEach((e,i)=>e.textContent=S.history[i].detail);
  $("#panel").innerHTML = TABS[tab](); draw();
}
function draw(){
  if(!S) return; const c=S.current, f=S.file, s=S.stats, ny=c.sample_rate/2;
  if($("#info")){ const list=[[t("name"),f.name],[t("size"),fmtSize(f.size)],[t("codec"),f.codec],[t("origSr"),f.sample_rate+" Hz"],[t("sr"),c.sample_rate+" Hz"],[t("nyquist"),ny+" Hz"],[t("channels"),c.channels],[t("bits"),f.bits?f.bits+" bit":t("compressed")],[t("bitrate"),f.bitrate?f.bitrate+" kb/s":"—"],[t("duration"),fmtTime(c.duration)],[t("samples"),c.samples.toLocaleString("en")],[t("pcm"),fmtSize(c.pcm_size)],[t("peak"),num(s.peak)+" ("+num(s.peak_db,1)+" dB)"],[t("rms"),num(s.rms,4)+" ("+num(s.rms_db,1)+" dB)"],[t("freq"),num(s.dominant,1)+" Hz"],[t("dc"),num(s.dc,5)],[t("clipped"),s.clipped]];
    [["title","songTitle"],["artist","artist"],["album","album"]].forEach(([k,l])=>{ if(f.tags[k]) list.push([t(l),f.tags[k]]); }); fill($("#info"),list); }
  if($("#spec")) plot($("#spec"),[{x:S.spectrum.freq,y:S.spectrum.db,color:C.teal}],{log:true,x0:20,x1:Math.max(40,ny),min:-120,max:0,unit:"dB / Hz"});
  if($("#gram")){ const [g,w,h]=setup($("#gram")), d=S.spectrogram, off=document.createElement("canvas"); off.width=d.length; off.height=128; const o=off.getContext("2d"), im=o.createImageData(d.length,128);
    const stops=[[5,6,9],[125,22,48],[217,174,79],[31,199,168],[220,250,255]];
    d.forEach((col,x)=>col.forEach((v,y)=>{ const p=v/255*3.999, i=Math.floor(p), r=p-i, k=((127-y)*d.length+x)*4; for(let j=0;j<3;j++) im.data[k+j]=stops[i][j]*(1-r)+stops[i+1][j]*r; im.data[k+3]=255; }));
    o.putImageData(im,0,0); g.drawImage(off,0,0,w,h); g.fillStyle="#fff"; g.font="10px Consolas"; g.fillText((ny/1000).toFixed(1)+" kHz",5,12); g.fillText("0",5,h-5); g.textAlign="right"; g.fillText(c.duration.toFixed(1)+" s",w-5,h-5); }
  if($("#qplot")) updateQuant();
  if($("#resp")) updateResponse();
  if($("#eqCurve")) eqCurve();
  if($("#fstats") && features){ const m=features.summary;
    fill($("#fstats"),[["ZCR",num(m.zcr,4)],["RMS",num(m.rms,4)],["Peak Amplitude",num(m.peak,4)],["Spectral Centroid",num(m.centroid,1)+" Hz"],["Spectral Flux",num(m.flux,4)],["Spectral Roll-off",num(m.rolloff,1)+" Hz"]]);
    const col={zcr:C.teal,rms:C.gold,peak:C.maroon,centroid:C.azure,flux:C.gold,rolloff:C.teal};
    Object.entries(features.series).forEach(([k,y])=>plot($("#f_"+k),[{y,color:col[k]}],{x1:features.duration,min:0,unit:"s"})); }
  if($("#xstats") && exportInfo) fill($("#xstats"),exportInfo());
}
let qTimer, rTimer;
function updateQuant(){ clearTimeout(qTimer); qTimer=setTimeout(async()=>{ try{
  const q=quant=await api("/api/quant",{bits:V.bits,start:V.qat}); if(!$("#qplot")) return;
  const x1=q.start+(q.original.length-1)/S.current.sample_rate, amp=Math.max(.02,...q.original.map(Math.abs),...q.quantized.map(Math.abs))*1.15;
  plot($("#qplot"),[{y:q.original,color:C.azure},{y:q.quantized,color:C.gold,step:true,dots:true}],{x0:q.start,x1,min:-amp,max:amp,unit:"s"});
  plot($("#eplot"),[{y:q.error,color:C.maroon,dots:true}],{x0:q.start,x1,unit:"s"});
  fill($("#qstats"),[[t("levels"),q.levels.toLocaleString("en")],[t("step"),q.step.toExponential(3)],[t("maxErr"),q.max_error.toExponential(3)],[t("mse"),q.mse.toExponential(3)],[t("sqnr"),num(q.sqnr,2)+" dB"],[t("sqnrT"),num(q.sqnr_theory,2)+" dB"],[t("pcmRate"),num(q.bitrate,1)+" kb/s"],[t("nyquist"),q.nyquist+" Hz"]]);
}catch(e){ toast(e.message,true); } },150); }
function filterParams(){ const k=V.ftype||"lowpass", p={kind:k};
  if(k==="notch") Object.assign(p,{freq:V.nfreq,q:V.q}); else { p.order=V.order; if(k!=="lowpass") p.low=V.low; if(k!=="highpass") p.high=V.high; } return p; }
function updateResponse(){ clearTimeout(rTimer); rTimer=setTimeout(async()=>{ try{
  const r=await api("/api/response",filterParams()); if($("#resp")) plot($("#resp"),[{x:r.freq,y:r.db,color:C.gold}],{log:true,x0:20,x1:r.freq.at(-1),min:-90,max:12,unit:"dB / Hz"});
}catch(e){ toast(e.message,true); } },150); }
function eqCurve(){
  audioInit(); syncEq(); const top=Math.min(20000,S.current.sample_rate/2,ctx.sampleRate/2), f=Float32Array.from({length:300},(_,i)=>20*(top/20)**(i/299));
  const total=Array(300).fill(V.preamp||0), mag=new Float32Array(300), ph=new Float32Array(300);
  chain.forEach(n=>{ n.getFrequencyResponse(f,mag,ph); mag.forEach((m,i)=>total[i]+=20*Math.log10(m)); });
  plot($("#eqCurve"),[{x:[...f],y:total,color:C.gold}],{log:true,x0:20,x1:top,min:-24,max:24,unit:"dB / Hz"});
}

/* ---------- العمليات ---------- */
function run(op, params, detail=""){ return task(async()=>{ await setState(await api("/api/process",{op,params,detail})); toast(t("done")); }); }
function resetEq(){ eqGains.fill(0); V.preamp=0; V.preset="flat"; }
const ACT = {
  movie:()=>run("mode",{name:"movie"},"Movie"), music:()=>run("mode",{name:"music"},"Music"), voice:()=>run("mode",{name:"voice"},"Voice"),
  virtualizer:()=>run("virtualizer",{amount:V.virt}), widener:()=>run("widener",{width:V.width},"×"+V.width), dialogue:()=>run("dialogue",{gain_db:V.dlg},V.dlg+" dB"),
  bass:()=>run("bass",{amount:V.bamt,cutoff:V.bcut}), leveler:()=>run("leveler",{target_db:V.ltar,amount:V.lamt}), night:()=>run("night",{amount:V.namt}),
  hiss:()=>run("hiss_reduction",{depth_db:V.hdep,threshold_db:V.hth},V.hdep+" dB"), goExport:()=>{ V.fmt="ac3_51"; V.kbps=448; tab="tabExport"; render(); },
  quantize:()=>run("quantize",{bits:V.bits,dither:V.dither},V.bits+" bit"),
  resample:()=>run("resample",{new_sr:+V.newSr,antialias:V.aa},V.newSr+" Hz"),
  subsample:()=>run("subsample",{factor:V.factor,antialias:V.aa2},"M="+V.factor),
  filter:()=>{ const p=filterParams(); run("filter",p,p.kind+" "+(p.kind==="notch"?p.freq:[p.low,p.high].filter(Boolean).join("-"))+" Hz"); },
  subtract:()=>run("subtract",{alpha:V.alpha,beta:V.beta,noise_seconds:V.noiseSec},"α="+V.alpha),
  wiener:()=>run("wiener",{smoothing:V.smooth,floor:V.wfloor,noise_seconds:V.noiseSec}),
  gate:()=>run("gate",{strength:V.strength,threshold:V.thresh,noise_seconds:V.noiseSec},Math.round(V.strength*100)+"%"),
  addnoise:()=>run("addnoise",{kind:V.ntype,snr_db:V.snr,hum_freq:V.humF},V.ntype+" "+V.snr+" dB"),
  amplify:()=>run("amplify",{gain_db:V.gain},V.gain+" dB"), normalize:()=>run("normalize",{target_db:V.target},V.target+" dB"),
  fade:()=>run("fade",{fade_in:V.fin,fade_out:V.fout}), compressor:()=>run("compressor",{threshold_db:V.cth,ratio:V.ratio},V.ratio+":1"),
  reverse:()=>run("reverse",{}), mono:()=>run("mono",{}),
  eq:()=>task(async()=>{ const s=await api("/api/process",{op:"eq",params:{gains:eqGains,preamp:V.preamp}}); resetEq(); await setState(s); toast(t("done")); }),
  eqzero:()=>{ resetEq(); syncEq(); render(); },
  analyze:()=>task(async()=>{ features=await api("/api/features",{rolloff:V.roll/100}); render(); }),
  csv:()=>{ const k=Object.keys(features.series), n=features.series.zcr.length;
    const rows=["time_s,"+k.join(",")].concat([...Array(n)].map((_,i)=>[(i/n*features.duration).toFixed(3),...k.map(x=>features.series[x][i])].join(",")));
    saveBlob(new Blob([rows.join("\n")],{type:"text/csv"}),"audio_features.csv"); },
  save:()=>task(async()=>{ const r=await api("/api/save",{format:V.fmt,bitrate:+V.kbps}); showSize(r.size,r.original,r.path); toast(t("savedAt")+": "+r.path); }),
  download:()=>task(async()=>{ const r=await api("/api/export",{format:V.fmt,bitrate:+V.kbps}), b=await r.blob(); saveBlob(b,decodeURIComponent(r.headers.get("X-Filename"))); showSize(b.size,+r.headers.get("X-Original")); }),
};
function showSize(size,orig,path){ const pcm=S.current.pcm_size; exportInfo=()=>{ const l=[[t("outSize"),fmtSize(size)],[t("size"),fmtSize(orig)],[t("ratioO"),(size/orig*100).toFixed(1)+"%"],[t("ratioP"),(pcm/size).toFixed(2)+" : 1"]]; if(path) l.push([t("savedAt"),path]); return l; }; draw(); }
function saveBlob(b,name){ const a=document.createElement("a"); a.href=URL.createObjectURL(b); a.download=name; a.click(); setTimeout(()=>URL.revokeObjectURL(a.href),5000); }
function upload(file){ if(!file) return; task(async()=>{ audioInit(); const s=await api("/api/upload?name="+encodeURIComponent(file.name),null,file); resetEq(); exportInfo=null; tab="tabInfo"; await setState(s,true); }); }
const go = i => task(async()=>setState(await api("/api/goto",{index:i})));

/* ---------- الأحداث ---------- */
document.addEventListener("click",e=>{
  const b=e.target.closest("button,li,#drop"); if(!b) return;
  if(b.classList.contains("langBtn")){ lang=1-lang; render(); }
  else if(b.dataset.tab){ tab=b.dataset.tab; render(); }
  else if(b.dataset.act) ACT[b.dataset.act]();
  else if(b.dataset.step) go(+b.dataset.step);
  else if(b.id==="start"){ $("#intro").hidden=true; $("#app").hidden=false; audioInit(); render(); }
  else if(b.id==="home"){ if(source) pause(); $("#app").hidden=true; $("#intro").hidden=false; }
  else if(["open","browse","drop"].includes(b.id)) $("#file").click();
  else if(b.id==="demo"){ e.stopPropagation(); task(async()=>{ audioInit(); const s=await api("/api/demo"); resetEq(); exportInfo=null; tab="tabInfo"; await setState(s,true); }); }
  else if(b.id==="play") source?pause():play();
  else if(b.id==="stop"){ halt(); offset=0; }
  else if(b.id==="undo") go(S.index-1); else if(b.id==="redo") go(S.index+1); else if(b.id==="reset") go(0);
});
document.addEventListener("input",e=>{
  const el=e.target;
  if(el.dataset.band){ eqGains[+el.dataset.band]=+el.value; el.previousElementSibling.textContent=el.value; syncEq(); eqCurve(); return; }
  if(el.id==="volume") return syncEq();
  const id=el.dataset.v; if(!id) return;
  V[id]= el.type==="checkbox"?el.checked : el.type==="range"?+el.value : el.value;
  if(el.type==="range") el.parentElement.querySelector("output").textContent=el.value+" "+el.dataset.u;
  if(id==="bits"||id==="qat") updateQuant();
  if(["low","high","order","nfreq","q"].includes(id)) updateResponse();
  if(id==="preamp"){ syncEq(); eqCurve(); }
});
document.addEventListener("change",e=>{
  if(e.target.id==="file"){ upload(e.target.files[0]); e.target.value=""; }
  if(e.target.id==="ab"||e.target.id==="loop"){ const was=!!source; if(was) pause(); offset=Math.min(offset,duration()); if(was) play(); }
  if(e.target.dataset.v==="ftype") render();
  if(e.target.dataset.v==="preset"){ PRESETS[V.preset].forEach((g,i)=>eqGains[i]=g); syncEq(); render(); }
});
$("#wave").addEventListener("click",e=>{ const r=e.target.getBoundingClientRect(); seek((e.clientX-r.left)/r.width*duration()); });
document.addEventListener("keydown",e=>{
  if($("#app").hidden||!S) return;
  if((e.ctrlKey||e.metaKey)&&e.code==="KeyZ"){ e.preventDefault(); const i=S.index+(e.shiftKey?1:-1); if(i>=0&&i<S.history.length) go(i); }
  else if((e.ctrlKey||e.metaKey)&&e.code==="KeyY"){ e.preventDefault(); if(S.index<S.history.length-1) go(S.index+1); }
  else if(e.code==="Space"&&!/INPUT|SELECT|BUTTON/.test(e.target.tagName)){ e.preventDefault(); source?pause():play(); }
});
let depth=0;
addEventListener("dragenter",e=>{ e.preventDefault(); depth++; document.body.classList.add("drag"); });
addEventListener("dragleave",()=>{ if(--depth<=0){ depth=0; document.body.classList.remove("drag"); } });
addEventListener("dragover",e=>e.preventDefault());
addEventListener("drop",e=>{ e.preventDefault(); depth=0; document.body.classList.remove("drag"); if($("#app").hidden){ $("#intro").hidden=true; $("#app").hidden=false; } upload(e.dataTransfer.files[0]); });
addEventListener("resize",draw);
audioInit(); render(); requestAnimationFrame(frame);
