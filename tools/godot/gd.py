# runs Godot, stops at the first script error or when it says done; prints distinct problem lines
import glob,os,subprocess,sys,time,re,threading
here=glob.glob(os.path.join(os.path.dirname(os.path.abspath(__file__)),'../../.engine/Godot_*[0-9a-z]')) # what the build fetched on Linux
here=[f for f in here if os.access(f,os.X_OK)]
lim=float(sys.argv[1]); p=subprocess.Popen([os.environ.get('GODOT') or (here[0] if here else '/Applications/Godot.app/Contents/MacOS/Godot')]+sys.argv[2:],stdout=subprocess.PIPE,stderr=subprocess.STDOUT,text=True,errors='replace')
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
