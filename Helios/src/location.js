// Local 0,0,+7 points towards the passage entrance. +Z runs aft in the ship frame.
export const rooms=[
 ['bridge','驾驶舱','FLIGHT DECK','BR',0,0,'#77deff'],
 ['spine','太空走廊','SKYBRIDGE','A0',0,10,'#a3dfff'],
 ['lounge','生活区','HABITAT','01',1,24,'#ffb676'],
 ['cryo','冬眠区','CRYOSTASIS','02',-1,24,'#87eeff'],
 ['mess','食堂','MESS HALL','03',1,39,'#ffba83'],
 ['gym','健身房','TRAINING','04',-1,39,'#ffa060'],
 ['pool','无重力泳池','ZERO-G POOL','05',1,54,'#4ae4ff'],
 ['garden','植物温室','BIOSPHERE','06',-1,54,'#96eab2'],
 ['conference','会议室','CONFERENCE','07',1,69,'#a8ceff'],
 ['tactical','作战室','TACTICAL','08',-1,69,'#ff8066'],
 ['hangar','机库','HANGAR','09',0,97.5,'#ffd484']
].map(([id,name,en,code,s,z,color])=>({id,name,en,code,s,x:s*10.2,z,color}))
export const roomById=Object.fromEntries(rooms.map(r=>[r.id,r]))
