import re
S='base.html'
s=open(S).read(); i=s.index('<script>'); head,js=s[:i],s[i:]
def seg(a,b): x=js.index(a); return js[x:js.index(b,x)]
def sub(t,*rs):
    for a,b in rs:
        assert t.count(a)>=1,a[:90]; t=t.replace(a,b)
    return t
head=re.sub(r'<meta name="claude:search"[^>]*>\n?','',head).replace('Atelier Ledge, prototype','Atelier · mes sessions')
head=re.sub(r'<p class="hint".*?</p>','<div class="demo" role="group" aria-label="Essais d’animation"></div><div class="edit" role="group" aria-label="Animations du pack" hidden><b>pack.json</b><textarea spellcheck="false" aria-label="Animations du pack, en JSON"></textarea><p role="status"></p></div><div class="tl-bar"></div>',head)
head=head.replace('.toast{position',open('extra.css').read()+'.toast{position',1)
A=seg("const MARK=","const Z=[[")
A=A.replace('&#39;','&#39;')
B=seg("let uid=0;","const FAM=")
C=seg("const toast=","const count=")
C=sub(C,("['Projets','M4 6h6l2 2h8v11H4z',2]","['Projets','M4 6h6l2 2h8v11H4z',1]"))
E=seg("const scr=(x,y)","const el={};")
F=seg("/* Tout ce qui dépend de la vue","/* Chat */")
F=re.sub(r"const b=\$\('\.say'\);if\(b&&bubble\)\{.*?\+'px'\}\n","says();\n",F,flags=re.S)
F=sub(F,("(H-86)/","(H-104)/"),("(H-44-","(H-58-"))
G=seg("/* Déplacer, zoomer */","/* Gestes */")
G=sub(G,(".chat,.ctl,.ag,.chip,.say",".chat,.ctl,.tl-bar,.demo,.edit,.ag,.chip,.say"),("ZP[g0.z][0]=g0.o[0]+dx/Vw.s;ZP[g0.z][1]=g0.o[1]+dy/Vw.s;place()","ZP[g0.z]=[g0.o[0]+dx/Vw.s,g0.o[1]+dy/Vw.s];held.add(g0.z);place()"),("e.target.closest('.chat')&&!e.ctrlKey","e.target.closest('.chat,.tl-bar,.edit')&&!e.ctrlKey"))
app=open('app.js').read()
import base64,json,glob,os
app=app.replace('/*@STRIPS*/',json.dumps({os.path.basename(f):'data:image/webp;base64,'+base64.b64encode(open(f,'rb').read()).decode() for f in sorted(glob.glob('pack-anim/*.webp'))}))
for k,v in dict(BASE=A,LOGO=B,FRAME=C,SCR=E,VIEW=F,MOVE=G).items(): app=app.replace('/*@'+k+'*/',v)
open('src.html','w').write(head+'<script>\n{\n'+app+'\n}\n</script>\n</body>\n</html>\n')
