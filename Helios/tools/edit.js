// Camera edit list, in exact frames at 24 fps. Only live 3D geometry in each shot.
export const fps=24
export const takes=[
 ['dawn',0],['departure',4.5],['flight',9],['spine',12.5],
 ['lounge',16.5],['mess',20.25],['gym',23],['cryo',25.75],
 ['garden',29],['pool',32.25],['tactical',36.5],['conference',39.5],
 ['hangar',42.75],['escape',48.25],['jump',51.5],['saturn',61],
 ['end',66]
]
export const clips=takes.slice(0,-1).map(([id,time],idx)=>({id,time,length:takes[idx+1][1]-time}))
export const frames=takes.at(-1)[1]*fps
export const clipAt=seconds=>clips.findLast(k=>seconds>=k.time)

