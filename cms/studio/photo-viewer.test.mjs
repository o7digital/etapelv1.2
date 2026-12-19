import test from 'node:test';
import assert from 'node:assert/strict';
import {zoomAt} from './public/photo-viewer.js';

const view = {stageWidth:1200,stageHeight:900,width:1000,height:800,x:0,y:0,zoom:1};
const centre = {x:0,y:0};

test('Zoom keeps the point under the cursor stationary',()=>{
  const cursor={x:180,y:-130};
  const next=zoomAt(view,2.5,cursor);
  assert.equal((cursor.x-next.x)/next.zoom,cursor.x);
  assert.equal((cursor.y-next.y)/next.zoom,cursor.y);
  const fit=zoomAt({...view,...next},1,cursor);
  assert.equal(fit.zoom,1);
  assert.equal(Math.abs(fit.x)+Math.abs(fit.y),0);
});

test('A pinch can translate the midpoint and enlarge the photo in one step',()=>{
  const start={x:100,y:80}, end={x:130,y:160};
  const next=zoomAt({...view,zoom:2,x:-100,y:40},3,start,end);
  assert.deepEqual(next,{zoom:3,x:-170,y:100});
});

test('Panning keeps edges in view and centres the short side of a panorama',()=>{
  const wide={...view,height:150};
  const next=zoomAt(wide,2,centre,{x:800,y:400});
  assert.equal(next.x,400);
  assert.equal(Math.abs(next.y),0);
  assert.equal(zoomAt(view,100,centre).zoom,8);
  assert.equal(zoomAt(view,0,centre).zoom,1);
});
