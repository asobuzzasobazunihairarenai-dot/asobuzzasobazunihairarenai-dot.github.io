// お正月のホーム（灰色の世界）を作る。続き1236
//   node tools/make-gray-newyear-home.mjs
// 元の絵（assets/home/wasteland.webp）に、地平線の日の出の光だけを重ねる。🔴 色は付けない（ユーザー判断）。
// 日を空に浮かせると月夜に見えるので、右の地平線から半分だけ出し、地平線ぞいを白ませてある。
// 青の国の方は make-blue-country.py（VIEW=home TIME=newyear）が描く。
import { chromium } from "playwright";
import fs from "node:fs";
const R = new URL("..", import.meta.url).pathname.replace(/^\/(?=[A-Za-z]:)/, "");
const ROOT = decodeURIComponent(R);
const b=await chromium.launch(),p=await b.newPage();const u="data:image/webp;base64,"+fs.readFileSync(ROOT + "/assets/home/wasteland.webp").toString("base64");
const o=await p.evaluate(async u=>{
 const im=new Image();im.src=u;await im.decode();const W=1600,H=900,X=1296,Y=586,c=Object.assign(document.createElement("canvas"),{width:W,height:H}),g=c.getContext("2d");g.drawImage(im,0,0,W,H);
 const rad=(ctx,r,st,sx=1,sy=1)=>{ctx.save();ctx.translate(X,Y);ctx.scale(sx,sy);const q=ctx.createRadialGradient(0,0,0,0,0,r);for(const[a,k]of st)q.addColorStop(a,`rgba(236,241,250,${k})`);ctx.fillStyle=q;ctx.fillRect(-3000,-3000,6000,6000);ctx.restore();};
 // 光の層（光だけを描いてから、地形より奥＝空にだけ濃く、手前には薄く重ねる）
 const l=Object.assign(document.createElement("canvas"),{width:W,height:H}),k=l.getContext("2d");
 const hz=k.createLinearGradient(0,600,0,250);hz.addColorStop(0,"rgba(232,238,248,.5)");hz.addColorStop(.35,"rgba(226,233,246,.3)");hz.addColorStop(1,"rgba(220,228,244,0)");k.fillStyle=hz;k.fillRect(0,0,W,600);
 rad(k,1150,[[0,.5],[.35,.24],[1,0]],1.3,.5);rad(k,460,[[0,.55],[.4,.24],[1,0]],1.7,.62);rad(k,190,[[0,.8],[.4,.42],[1,0]],1.15,1);
 k.globalCompositeOperation="lighter";k.filter="blur(16px)";for(let i=0;i<15;i++){const a=-Math.PI+(i+.5)/15*Math.PI+Math.sin(i*7.3)*.12,w=.03+.05*Math.abs(Math.sin(i*3.1)),r=460+420*Math.abs(Math.sin(i*5.7));const q=k.createRadialGradient(X,Y,30,X,Y,r);q.addColorStop(0,"rgba(236,241,250,.10)");q.addColorStop(1,"rgba(236,241,250,0)");k.fillStyle=q;k.beginPath();k.moveTo(X,Y);k.arc(X,Y,r,a-w,a+w);k.fill();}k.filter="none";
 k.globalCompositeOperation="source-over";k.fillStyle="#fbfcff";k.shadowColor="rgba(240,245,255,.95)";k.shadowBlur=34;k.beginPath();k.arc(X,Y,46,0,7);k.fill();k.fill();k.shadowBlur=0;
 // 日の前と空に、横へ流れる薄い雲。日に近いほど、ふちが明るい
 let sd=7;const rn=()=>(sd=(sd*16807)%2147483647)/2147483647;
 for(let i=0;i<120;i++){const x=rn()*1800-100,y=180+rn()*390,rw=90+rn()*260,rh=3+rn()*11;if(y>Y-95&&Math.abs(x-X)<rw+70)continue;const d=Math.hypot((x-X)/1.7,y-Y),n=Math.max(0,1-d/620);k.save();k.translate(x,y);k.filter="blur("+(3+rn()*6).toFixed(1)+"px)";k.globalCompositeOperation=rn()<.5?"destination-out":"lighter";k.fillStyle=k.globalCompositeOperation==="lighter"?"rgba(238,243,252,"+(.03+.2*n*n)+")":"rgba(0,0,0,"+(.12+.3*rn())+")";k.beginPath();k.ellipse(0,0,rw,rh,(rn()-.5)*.08,0,7);k.fill();k.restore();}
 const sky=new Path2D("M0 0H1600V598L1450 594L1130 590L1105 562H495L470 590L300 592L0 598Z");
 g.globalCompositeOperation="screen";g.save();g.clip(sky);g.drawImage(l,0,0);g.restore();
 const land=new Path2D("M0 598L300 592L470 590L495 562H1105L1130 590L1450 594L1600 598V900H0Z");g.save();g.clip(land);g.globalAlpha=.3;g.filter="blur(6px)";g.drawImage(l,0,60);g.filter="none";
 // 台のふちに当たる光
 g.globalAlpha=.8;const e=g.createLinearGradient(495,0,1105,0);e.addColorStop(0,"rgba(236,241,250,0)");e.addColorStop(.78,"rgba(236,241,250,.75)");e.addColorStop(1,"rgba(236,241,250,.2)");g.fillStyle=e;g.fillRect(495,562,610,2.5);g.restore();
 return c.toDataURL("image/webp",.9);},u);
fs.writeFileSync(ROOT + "/assets/home/wasteland-newyear.webp",Buffer.from(o.split(",")[1],"base64"));await b.close();
