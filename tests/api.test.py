"""Run against an isolated server: VILLAGE_TEST_URL=http://localhost:8088 python tests/api.test.py"""
import json,os,urllib.request,urllib.error,http.cookiejar
URL=os.environ.get('VILLAGE_TEST_URL','http://localhost:8088')
TOKEN=os.environ.get('VILLAGE_TEST_TEACHER_TOKEN','local-test-teacher')
jar=http.cookiejar.CookieJar();client=urllib.request.build_opener(urllib.request.HTTPCookieProcessor(jar))
def request(path,data=None,teacher=None):
 headers={'Content-Type':'application/json'}
 if teacher:headers['Authorization']='Bearer '+teacher
 req=urllib.request.Request(URL+path,data=json.dumps(data).encode() if data is not None else None,headers=headers)
 try:
  with client.open(req) as r:return r.status,json.load(r)
 except urllib.error.HTTPError as r:
  raw=r.read().decode()
  try:return r.code,json.loads(raw)
  except ValueError:return r.code,raw
assert request('/api/session')[0]==200
assert request('/api/teacher/notes')[0]==401
assert request('/api/notes',{'mission':'supply','body':'아직 풀지 않은 학생은 이 쪽지를 제출하면 안 돼요.'})[0]==403
assert request('/api/completions',{'mission':'supply','code':'pickup()'})[0]==400
code="""for site in sites():
    while need(site) > 0:
        if load() == 0:
            if location() != 'hq':
                travel('hq')
            pickup()
        if location() != site:
            travel(site)
        deliver()"""
assert request('/api/completions',{'mission':'supply','code':code})[0]==200
assert request('/api/notes',{'mission':'supply','body':'구역별 수요를 먼저 살펴보고 적재량이 남았는지 확인하세요.'})[0]==201
_,data=request('/api/notes?mission=supply');nid=data['own'][0]['id']
assert not any(n['id']==nid for n in data['notes'])
assert request('/api/teacher/notes',{'id':nid,'status':'approved'},'wrong-token')[0]==401
assert request('/api/teacher/notes',{'id':nid,'status':'approved'},TOKEN)[0]==200
_,data=request('/api/notes?mission=supply');assert any(n['id']==nid for n in data['notes'])
for _ in range(2):assert request('/api/reactions',{'id':nid,'kind':'helpful'})[0]==200
_,data=request('/api/notes?mission=supply');assert next(n for n in data['notes'] if n['id']==nid)['helpful']==1
assert request('/api/reactions',{'id':nid,'kind':'report'})[0]==200
assert request('/api/login',{'student_no':'20202'})[0]==200
assert request('/api/progress',{'drafts':{'supply':{'code':code,'mode':'python','blocks':[]}}})[0]==200
assert request('/api/progress')[1]['drafts']['supply']['code']==code
assert request('/api/logout',{})[0]==200
assert request('/api/progress')[1]['drafts']=={}
assert request('/data/village.sqlite3')[0]==404
print('API tests passed: completion verification, pending isolation, teacher authorization, approval, reactions, login/progress and private files.')
# A newly verified session gets a one-time reward; cosmetics affect only the chosen identity.
assert request('/api/completions',{'mission':'supply','code':code})[0]==200
assert request('/api/completions',{'mission':'supply','code':code})[0]==200
assert request('/api/wallet')[1]['coins']==50
assert request('/api/purchase',{'item':'raincoat','target':'mayor'})[0]==200
assert request('/api/equip',{'item':'raincoat','resident':'mocha','slot':'body'})[0]==403
assert request('/api/equip',{'item':'raincoat','resident':'mayor','slot':'body'})[0]==200
assert request('/api/purchase',{'item':'bow','target':'mayor'})[0]==200
assert request('/api/equip',{'item':'bow','resident':'mayor','slot':'head'})[0]==200
wallet=request('/api/wallet')[1]
assert wallet['coins']==0 and wallet['equipped']['mayor']=={'body':'raincoat','head':'bow'}
assert wallet['equipped'].get('mocha',{})=={}
assert request('/api/purchase',{'item':'raincoat','target':'mayor'})[0]==400
assert request('/api/purchase',{'item':'sunhat','target':'mocha'})[0]==400
assert request('/api/equip',{'item':'','resident':'mayor','slot':'body'})[0]==200
assert request('/api/wallet')[1]['equipped']['mayor']=={'head':'bow'}
print('Wallet tests passed: one-time rewards, separate identities and slots, ownership checks, duplicate purchases and insufficient funds.')
