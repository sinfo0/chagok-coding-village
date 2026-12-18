"""python server.py — SQLite-backed village game, no third-party dependencies."""
from http.server import ThreadingHTTPServer, SimpleHTTPRequestHandler
from pathlib import Path
from http.cookies import SimpleCookie
from urllib.parse import urlparse,parse_qs
import sqlite3,json,os,secrets,hashlib,hmac,subprocess,time,re
ROOT=Path(__file__).resolve().parent
DB=Path(os.environ.get('VILLAGE_DB',str(ROOT/'data/village.sqlite3')))
DB.parent.mkdir(parents=True,exist_ok=True)
TOKEN=os.environ.get('TEACHER_TOKEN','')
SECRET_FILE=DB.parent/'identity.key'
if not SECRET_FILE.exists():SECRET_FILE.write_bytes(secrets.token_bytes(32));SECRET_FILE.chmod(0o600)
IDENTITY_KEY=SECRET_FILE.read_bytes()
FAQ=[('all','반복문과 선택문은 언제 함께 쓰나요?','여러 구역을 하나씩 확인하는 일은 반복하고, 각 구역의 상태에 따라 달라지는 행동은 선택문으로 분리해보세요.'),('all','while가 끝나지 않아요.','조건에 사용하는 값이 반복 안에서 바뀌는지 보세요. 이동만 반복하면 남은 수요는 줄어들지 않아요.'),('all','정답은 한 가지인가요?','아니요. 모든 수요를 예산 안에서 충족하면 여러 계획을 인정해요. 이후 명령 수와 이동 비용을 줄여보세요.'),('all','블록과 파이썬의 결과가 다른가요?','같은 계획이면 같은 결과예요. 블록의 들여쓰기 수준은 파이썬의 명령 묶음과 같아요.'),('supply','차량이 가득 찼다고 나와요.','차량에는 최대 3개가 들어가요. 현재 적재량과 목적지의 남은 수요를 함께 확인하세요.'),('water','수요가 0인 구역은 어떻게 하나요?','모든 구역에 무조건 공급하지 말고, 그 구역에 아직 필요한 양이 있는지 검사해보세요.'),('adaptive','이번 상황은 성공했는데 추가 검증은 실패했어요.','특정 숫자만큼 실행하는 계획인지 살펴보세요. 현재 수요와 재고를 조회하면 상황 변화에 대응할 수 있어요.')]
def connect():
 c=sqlite3.connect(DB,timeout=10);c.row_factory=sqlite3.Row;c.execute('pragma foreign_keys=on');return c
with connect() as c:
 c.executescript('''pragma journal_mode=WAL;
 create table if not exists sessions(id text primary key,created integer not null);
 create table if not exists missions(id text primary key,fixture text not null,enabled integer not null default 1);
 create table if not exists equip_slots(session text references sessions(id),resident text not null,slot text not null,item text not null,primary key(session,resident,slot));
 create table if not exists equipment(session text references sessions(id),resident text not null,item text not null,primary key(session,resident));
 create table if not exists purchases(id integer primary key,session text not null references sessions(id),item text not null,cost integer not null,x real,y real);
 create table if not exists progress(session text primary key references sessions(id),body text not null);
 create table if not exists completions(session text references sessions(id),mission text,primary key(session,mission));
 create table if not exists faqs(id integer primary key,mission text not null,question text not null,answer text not null);
 create table if not exists notes(id integer primary key,session text not null references sessions(id),mission text not null,body text not null,status text not null default 'pending' check(status in ('pending','approved','rejected')),created integer not null);
 create table if not exists reactions(session text references sessions(id),note integer references notes(id),kind text check(kind in ('helpful','report')),primary key(session,note,kind));''')
 if 'target' not in [row[1] for row in c.execute('pragma table_info(purchases)')]:c.execute("alter table purchases add column target text not null default 'mayor'")
 if not c.execute('select 1 from missions limit 1').fetchone():
  presets=json.loads(subprocess.check_output(['node','-e',"process.stdout.write(JSON.stringify(require('./board-engine.js').fixtures))"],cwd=ROOT,text=True))
  c.executemany('insert into missions(id,fixture) values(?,?)',[(k,json.dumps(v,ensure_ascii=False)) for k,v in presets.items()])
 if not c.execute('select 1 from faqs limit 1').fetchone():c.executemany('insert into faqs(mission,question,answer) values(?,?,?)',FAQ)
def validate_fixture(f):
 if not isinstance(f,dict):raise ValueError('문제 내용을 확인하세요.')
 title=f.get('title','');brief=f.get('brief','');kind=f.get('kind')
 if not isinstance(title,str) or not 2<=len(title)<=80 or not isinstance(brief,str) or not 10<=len(brief)<=1500:raise ValueError('제목 2~80자, 설명 10~1500자로 입력하세요.')
 if kind not in ('garden','inspect','sort','build','logistics'):raise ValueError('지원하는 문제 유형을 고르세요.')
 for k,default in [('budget',40),('limit',12)]:
  if not isinstance(f.get(k,default),int) or not 1<=f.get(k,default)<=200:raise ValueError('예산·심화 줄 수는 1~200 정수입니다.')
 out={k:f.get(k,d) for k,d in [('title',''),('brief',''),('budget',40),('limit',12),('weather','맑음')]};out['kind']=kind
 if kind in ('garden','inspect'):
  cells=f.get('cells')
  if not isinstance(cells,list) or not 2<=len(cells)<=12 or not all(type(n)==int and n in (0,1,2) for n in cells):raise ValueError('상태는 0~2의 정수 배열, 길이 2~12로 입력하세요.')
  if kind=='inspect' and any(n not in (0,1) for n in cells):raise ValueError('점검 상태는 0(정상), 1(고장)입니다.')
  out['cells']=cells;out['stock']=sum(n==0 for n in cells)+1
 elif kind=='sort':
  values=f.get('values');direction=f.get('direction','asc')
  if not isinstance(values,list) or not 3<=len(values)<=8 or not all(type(n)==int and 0<=n<=99 for n in values) or direction not in ('asc','desc'):raise ValueError('정렬 값은 0~99 정수 3~8개, 방향은 asc 또는 desc입니다.')
  out.update(values=values,direction=direction)
 elif kind=='build':
  plan=f.get('plan')
  if not isinstance(plan,list) or not 2<=len(plan)<=6 or not all(isinstance(x,list) and len(x)==2 and isinstance(x[0],str) and re.fullmatch('[a-z가-힣0-9_]{1,24}',x[0]) and type(x[1])==int and 1<=x[1]<=9 for x in plan):raise ValueError('공정은 [[영문명, 필요 자재], ...] 형식으로 2~6개입니다.')
  if len(set(x[0] for x in plan))!=len(plan):raise ValueError('공정 이름은 서로 달라야 합니다.')
  out['plan']=plan
 else:
  demands=f.get('demands')
  if not isinstance(demands,dict) or set(demands)!=set(['school','park','shelter']) or not all(type(n)==int and 0<=n<=6 for n in demands.values()) or sum(demands.values())<1:raise ValueError('학교·공원·주거 수요를 0~6 정수로 설정하세요.')
  out.pop('kind');out['demands']=demands;out['stock']=sum(demands.values())+1
 return out
CATALOG={'raincoat':30,'bee':40,'wizard':40,'strawberry':50,'sunhat':25,'flowers':20,'starhat':35,'bow':20}
HEAD_ITEMS={'sunhat','flowers','starhat','bow'}
RESIDENTS={'mayor','mocha','sol','bori','duri','luna','bom','kong','cream','apple','snow','doctor','pinky','duckling','sunny'}
COSTUME_RESIDENT={'raincoat':'cat','bee':'cat','wizard':'squirrel','strawberry':'squirrel'}
def wallet(c,sid):
 earned=c.execute('select count(*) from completions where session=?',(sid,)).fetchone()[0]*50
 items=[dict(r) for r in c.execute('select id,item,cost,target from purchases where session=? order by id',(sid,))]
 return {'coins':earned-sum(i['cost'] for i in items),'items':items,'earned':earned,'equipped':{resident:{r[0]:r[1] for r in c.execute('select slot,item from equip_slots where session=? and resident=?',(sid,resident))} for resident in RESIDENTS}}
class Handler(SimpleHTTPRequestHandler):
 def __init__(self,*a,**kw):super().__init__(*a,directory=str(ROOT),**kw)
 def log_message(self,fmt,*args):pass
 def respond(self,data,status=200,cookie=None):
  b=json.dumps(data,ensure_ascii=False).encode();self.send_response(status);self.send_header('Content-Type','application/json; charset=utf-8');self.send_header('Cache-Control','no-store');self.send_header('X-Content-Type-Options','nosniff')
  if cookie:self.send_header('Set-Cookie','village_session='+cookie+'; HttpOnly; SameSite=Strict; Path=/'+('; Secure' if os.environ.get('HTTPS')=='1' else ''))
  self.end_headers();self.wfile.write(b)
 def session(self,c):
  cookie=SimpleCookie();cookie.load(self.headers.get('Cookie',''));sid=cookie.get('village_session');sid=sid.value if sid else ''
  return sid if c.execute('select 1 from sessions where id=?',(sid,)).fetchone() else None
 def teacher(self):return bool(TOKEN) and secrets.compare_digest(self.headers.get('Authorization',''),'Bearer '+TOKEN)
 def do_GET(self):
  path=urlparse(self.path).path;q=parse_qs(urlparse(self.path).query)
  if not path.startswith('/api/'):
   if path not in ('/','/index.html','/teacher.html','/engine.js','/village.js','/help.js','/style.css','/explore.js','/board-engine.js','/assets/og.png','/assets/favicon.ico','/assets/favicon-32.png','/assets/icon-192.png','/assets/icon-512.png','/assets/apple-touch-icon.png'):
    self.send_error(404);return
   return super().do_GET()
  with connect() as c:
   if path=='/api/session':
    sid=self.session(c);fresh=None
    if not sid:sid=fresh=secrets.token_urlsafe(32);c.execute('insert into sessions values(?,?)',(sid,int(time.time())))
    done=[r[0] for r in c.execute('select mission from completions where session=?',(sid,))]
    return self.respond({'completed':done,'storage':'sqlite','teacherAvailable':bool(TOKEN),'identified':bool(sid.startswith('student_'))},cookie=fresh)
   if path=='/api/catalog':
    return self.respond({r['id']:json.loads(r['fixture']) for r in c.execute('select * from missions where enabled=1 order by rowid')})
   if path=='/api/teacher/missions':
    if not self.teacher():return self.respond({'error':'교사 인증이 필요합니다.'},401)
    return self.respond([{'id':r['id'],'enabled':bool(r['enabled']),'fixture':json.loads(r['fixture'])} for r in c.execute('select * from missions order by rowid')])
   if path=='/api/wallet':
    sid=self.session(c);return self.respond(wallet(c,sid))
   if path=='/api/progress':
    sid=self.session(c);row=c.execute('select body from progress where session=?',(sid,)).fetchone()
    done=[r[0] for r in c.execute('select mission from completions where session=?',(sid,))]
    return self.respond({'drafts':json.loads(row[0]) if row else {},'completed':done})
   if path=='/api/faqs':
    mission=q.get('mission',['all'])[0]
    return self.respond([dict(r) for r in c.execute("select * from faqs where mission in ('all',?) order by mission desc,id",(mission,))])
   if path=='/api/notes':
    mission=q.get('mission',['supply'])[0];sid=self.session(c)
    rows=[dict(r) for r in c.execute("select n.id,n.mission,n.body,n.status,n.created,(select count(*) from reactions where note=n.id and kind='helpful') helpful from notes n where n.mission=? and n.status='approved' order by n.created desc limit 50",(mission,))]
    own=[dict(r) for r in c.execute('select id,body,status from notes where session=? and mission=? order by created desc',(sid,mission))] if sid else []
    voted=[list(r) for r in c.execute('select note,kind from reactions where session=?',(sid,))] if sid else []
    return self.respond({'notes':rows,'own':own,'reactions':voted})
   if path=='/api/teacher/notes':
    if not self.teacher():return self.respond({'error':'교사 인증이 필요합니다.'},401)
    return self.respond([dict(r) for r in c.execute("select id,mission,body,status,created,(select count(*) from reactions where note=notes.id and kind='report') reports from notes order by case status when 'pending' then 0 else 1 end, created desc limit 200")])
   return self.respond({'error':'없는 경로입니다.'},404)
 def do_POST(self):
  # Same-origin API only; no CORS access, no cookie-based teacher authorization.
  origin=self.headers.get('Origin')
  if origin and urlparse(origin).netloc!=self.headers.get('Host'):return self.respond({'error':'다른 사이트에서 요청할 수 없습니다.'},403)
  try:
   size=int(self.headers.get('Content-Length',0))
   if size>64000:return self.respond({'error':'요청이 너무 큽니다.'},413)
   data=json.loads(self.rfile.read(size));path=urlparse(self.path).path
   with connect() as c:
    sid=self.session(c)
    if path=='/api/logout':
     fresh=secrets.token_urlsafe(32);c.execute('insert into sessions values(?,?)',(fresh,int(time.time())))
     return self.respond({'ok':True},cookie=fresh)
    if path=='/api/login':
     student=str(data.get('student_no','')).strip()
     if not student.isascii() or not student.isdigit() or not 3<=len(student)<=12:return self.respond({'error':'학번은 숫자 3~12자리로 입력하세요.'},400)
     new_sid='student_'+hmac.new(IDENTITY_KEY,student.encode(),hashlib.sha256).hexdigest()
     c.execute('insert or ignore into sessions values(?,?)',(new_sid,int(time.time())))
     return self.respond({'ok':True},cookie=new_sid)
    if path=='/api/progress':
     if not sid or not sid.startswith('student_'):return self.respond({'error':'학번으로 접속하면 다른 기기에서 이어할 수 있어요.'},401)
     drafts=data.get('drafts')
     if not isinstance(drafts,dict) or len(json.dumps(drafts))>50000:return self.respond({'error':'편집 기록이 너무 큽니다.'},400)
     c.execute('insert into progress values(?,?) on conflict(session) do update set body=excluded.body',(sid,json.dumps(drafts)))
     return self.respond({'ok':True})
    if path=='/api/teacher/missions':
     if not self.teacher():return self.respond({'error':'교사 인증이 필요합니다.'},401)
     if 'enabled' in data:
      if not isinstance(data['enabled'],bool):return self.respond({'error':'출제 상태를 확인하세요.'},400)
      c.execute('update missions set enabled=? where id=?',(int(data['enabled']),data.get('id')));c.commit();return self.respond({'ok':True})
     try:fixture=validate_fixture(data.get('fixture'))
     except ValueError as e:return self.respond({'error':str(e)},400)
     mid=data.get('id')
     if mid:
      if not c.execute('select 1 from missions where id=?',(mid,)).fetchone():return self.respond({'error':'문제가 없습니다.'},404)
      if c.execute('select 1 from completions where mission=?',(mid,)).fetchone():return self.respond({'error':'학생이 완료한 문제는 새 문제로 복사해 수정하세요.'},409)
      c.execute('update missions set fixture=? where id=?',(json.dumps(fixture,ensure_ascii=False),mid))
     else:
      mid='custom_'+secrets.token_hex(6);c.execute('insert into missions(id,fixture) values(?,?)',(mid,json.dumps(fixture,ensure_ascii=False)))
     c.commit();return self.respond({'ok':True,'id':mid})
    if path=='/api/teacher/notes':
     if not self.teacher():return self.respond({'error':'교사 인증이 필요합니다.'},401)
     if data.get('status') not in ('approved','rejected'):return self.respond({'error':'승인 또는 반려를 선택하세요.'},400)
     cur=c.execute('update notes set status=? where id=?',(data['status'],int(data['id'])))
     return self.respond({'ok':bool(cur.rowcount)})
    if not sid:return self.respond({'error':'페이지를 새로 열어 접속해주세요.'},401)
    if path=='/api/purchase':
     item=data.get('item');price=CATALOG.get(item);target=data.get('target')
     if target not in RESIDENTS:return self.respond({'error':'옷을 사줄 캐릭터를 선택하세요.'},400)
     if price is None:return self.respond({'error':'없는 장식입니다.'},400)
     c.execute('begin immediate')
     if c.execute('select 1 from purchases where session=? and item=? and target=?',(sid,item,target)).fetchone():return self.respond({'error':'이미 구입한 옷이에요.'},400)
     if wallet(c,sid)['coins']<price:return self.respond({'error':'코인이 부족해요.'},400)
     if c.execute('select count(*) from purchases where session=?',(sid,)).fetchone()[0]>=60:return self.respond({'error':'장식은 60개까지 보관할 수 있어요.'},400)
     c.execute('insert into purchases(session,item,cost,target) values(?,?,?,?)',(sid,item,price,target));c.commit()
     return self.respond(wallet(c,sid))
    if path=='/api/equip':
     item=data.get('item');resident=data.get('resident');slot=data.get('slot')
     if resident not in RESIDENTS or slot not in ('body','head'):return self.respond({'error':'캐릭터와 옷·머리장식 칸을 확인하세요.'},400)
     if not item:c.execute('delete from equip_slots where session=? and resident=? and slot=?',(sid,resident,slot))
     else:
      if item not in CATALOG or (slot=='head')!=(item in HEAD_ITEMS) or not c.execute('select 1 from purchases where session=? and item=? and target=?',(sid,item,resident)).fetchone():return self.respond({'error':'그 캐릭터를 위해 구입한 아이템을 선택하세요.'},403)
      c.execute('insert into equip_slots values(?,?,?,?) on conflict(session,resident,slot) do update set item=excluded.item',(sid,resident,slot,item))
     c.commit();return self.respond(wallet(c,sid))
    mission=data.get('mission')
    if path=='/api/completions':
     row=c.execute('select fixture from missions where id=? and enabled=1',(mission,)).fetchone()
     if not row or not isinstance(data.get('code'),str) or len(data['code'])>6000:return self.respond({'error':'의뢰 또는 계획을 확인하세요.'},400)
     # Verify completion independently; client success flags cannot unlock note writing.
     result=subprocess.run(['node',str(ROOT/'verify.js')],input=json.dumps({'mission':mission,'code':data['code'],'fixture':json.loads(row[0])}),text=True,capture_output=True,timeout=3)
     if result.returncode:return self.respond({'error':'계획을 검증하지 못했습니다.'},400)
     outcome=json.loads(result.stdout)
     if not outcome.get('success'):return self.respond({'error':'아직 검증을 통과하지 못한 계획입니다.'},400)
     c.execute('insert or ignore into completions values(?,?)',(sid,mission));return self.respond({'ok':True})
    if path=='/api/notes':
     body=data.get('body','').strip()
     if not isinstance(body,str) or not 10<=len(body)<=240:return self.respond({'error':'쪽지는 10~240자로 작성하세요.'},400)
     if not c.execute('select 1 from completions where session=? and mission=?',(sid,mission)).fetchone():return self.respond({'error':'이 의뢰를 해결한 뒤 쪽지를 남길 수 있어요.'},403)
     recent=c.execute('select count(*) from notes where session=? and created>?',(sid,int(time.time())-3600)).fetchone()[0]
     if recent>=8:return self.respond({'error':'쪽지는 한 시간에 8개까지 남길 수 있어요.'},429)
     c.execute('insert into notes(session,mission,body,created) values(?,?,?,?)',(sid,mission,body,int(time.time())))
     return self.respond({'ok':True,'status':'pending'},201)
    if path=='/api/reactions':
     kind=data.get('kind');nid=data.get('id')
     if kind not in ('helpful','report') or not c.execute("select 1 from notes where id=? and status='approved'",(nid,)).fetchone():return self.respond({'error':'공개된 쪽지를 선택하세요.'},400)
     c.execute('insert or ignore into reactions values(?,?,?)',(sid,nid,kind));return self.respond({'ok':True})
    return self.respond({'error':'없는 경로입니다.'},404)
  except (ValueError,TypeError,AttributeError):return self.respond({'error':'입력 내용을 확인하세요.'},400)
  except subprocess.TimeoutExpired:return self.respond({'error':'실행 시간이 너무 길어요.'},400)
if __name__=='__main__':
 print('Village game: http://localhost:'+os.environ.get('PORT','8080'))
 if not TOKEN:print('Teacher approval is disabled. Set TEACHER_TOKEN to enable it.')
 ThreadingHTTPServer(('0.0.0.0',int(os.environ.get('PORT','8080'))),Handler).serve_forever()
