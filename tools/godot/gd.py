# runs Godot, stops at the first script error or when it says done; prints distinct problem lines
import os,subprocess,sys,time,re,threading
mac='/Applications/Godot.app/Contents/MacOS/Godot'
lim=float(sys.argv[1]); p=subprocess.Popen([os.environ.get('GODOT') or (mac if os.path.exists(mac) else 'godot')]+sys.argv[2:],stdout=subprocess.PIPE,stderr=subprocess.STDOUT,text=True,errors='replace')
cut=[]; threading.Timer(lim,lambda:(cut.append(1),p.kill())).start(); seen=set(); n=0; stop=None
for l in p.stdout:
  l=l.rstrip(); 
  if not l or re.search(r'Resource file not found|^\s*\d+:|No loader|Failed loading|Cannot open file|at: (_load|load|_copy)|backtrace|^\s*\[\d',l) or l in seen: continue
  seen.add(l); n+=1
  if n<70: print(l[:260],flush=True)
  if 'SCRIPT ERROR' in l and stop is None: stop=time.time()+1; threading.Timer(1,p.kill).start()
p.wait()
if cut: print(f'CUT SHORT after {lim:.0f} s, so this run says nothing',flush=True)
os._exit(1 if cut or stop else p.returncode)
