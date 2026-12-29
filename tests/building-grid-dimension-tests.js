/** Shared grid-bay dimension editing and downstream-grid propagation tests. */
'use strict';
const path = require('path');
const root = path.resolve(__dirname, '..');
global.window = global;
global.App = global.App || {};
require('../modules/building/buildingModel.js');
const Model = global.App.BuildingModel;
let pass = 0;
function check(label, condition) { if (!condition) throw new Error(`FAIL: ${label}`); pass += 1; }
function fixture() {
  return {
    grids: {
      x: [{id:'A',label:'A',position:0},{id:'B',label:'B',position:4000},{id:'C',label:'C',position:8000},{id:'D',label:'D',position:12000}],
      y: [{id:'1',label:'1',position:0},{id:'2',label:'2',position:5000},{id:'3',label:'3',position:10000}],
    },
    storeys: [{id:'gf',elevation:0}],
    physicalElements: [
      {id:'colB',type:'column',x:4000,y:0,gridXId:'B',gridYId:'1'},
      {id:'footC',type:'footing',x:8000,y:5000,gridXId:'C',gridYId:'2'},
      {id:'beamBC',type:'beam',start:{x:4000,y:0,z:0},end:{x:8000,y:0,z:0},startGrid:{xId:'B',yId:'1',x:'B',y:'1'},endGrid:{xId:'C',yId:'1',x:'C',y:'1'}},
      {id:'wallAB',type:'wall',start:{x:0,y:0,z:0},end:{x:4000,y:0,z:0},startGrid:{xId:'A',yId:'1',x:'A',y:'1'},endGrid:{xId:'B',yId:'1',x:'B',y:'1'}},
      {id:'slabAB',type:'slab',storeyId:'gf',gridRefs:{xStartId:'A',xEndId:'B',yStartId:'1',yEndId:'2'},corners:[{x:0,y:0,z:0},{x:4000,y:0,z:0},{x:4000,y:5000,z:0},{x:0,y:5000,z:0}]},
    ],
  };
}

const m = fixture();
const pairs = Model.getGridDimensionPairs(m,'x');
check('grid dimension pairs are generated between adjacent labelled axes', pairs.length===3 && pairs[0].startLabel==='A' && pairs[0].endLabel==='B' && pairs[0].distance===4000);
const yPairs = Model.getGridDimensionPairs(m,'y');
check('Y-axis dimensions are also generated from sorted grid positions', yPairs.length===2 && yPairs[0].distance===5000);

Model.setGridDimension(m,{axis:'x',startGridId:'A',endGridId:'B',distance:4500,lockBeyond:true});
check('locked downstream grids stay at their absolute positions', m.grids.x.find(g=>g.id==='C').position===8000 && m.grids.x.find(g=>g.id==='D').position===12000);
check('the edited bay adopts its new centre-to-centre spacing', m.grids.x.find(g=>g.id==='B').position===4500);
check('column instances attached to the edited grid move with it', m.physicalElements.find(e=>e.id==='colB').x===4500);
check('beam endpoint references follow the edited grid', m.physicalElements.find(e=>e.id==='beamBC').start.x===4500);
check('wall endpoint references follow the edited grid', m.physicalElements.find(e=>e.id==='wallAB').end.x===4500);
check('grid-referenced slab boundaries are regenerated from updated axes', m.physicalElements.find(e=>e.id==='slabAB').corners[1].x===4500);
check('locked downstream behaviour changes the following bay to absorb the delta', Model.getGridDimensionPairs(m,'x')[1].distance===3500);

const unlocked = fixture();
Model.setGridDimension(unlocked,{axis:'x',startGridId:'A',endGridId:'B',distance:4500,lockBeyond:false});
check('unlocked downstream grids translate by the same offset', unlocked.grids.x.find(g=>g.id==='C').position===8500 && unlocked.grids.x.find(g=>g.id==='D').position===12500);
check('unlocked downstream bays preserve their previous spacings', Model.getGridDimensionPairs(unlocked,'x').slice(1).every(pair=>pair.distance===4000));
check('elements attached to a downstream grid move with the translated grid', unlocked.physicalElements.find(e=>e.id==='footC').x===8500);
check('beam end reference also follows a translated downstream grid', unlocked.physicalElements.find(e=>e.id==='beamBC').end.x===8500);

let rejected=false;
try { Model.setGridDimension(fixture(),{axis:'x',startGridId:'A',endGridId:'B',distance:8500,lockBeyond:true}); } catch (error) { rejected=/overlap/i.test(error.message); }
check('locked dimension edit rejects an interval that would overlap the next grid', rejected);
let nonAdjacent=false;
try { Model.setGridDimension(fixture(),{axis:'x',startGridId:'A',endGridId:'C',distance:4500,lockBeyond:false}); } catch (error) { nonAdjacent=/adjacent/i.test(error.message); }
check('grid dimension edit only accepts adjacent grid lines', nonAdjacent);
let invalid=false;
try { Model.setGridDimension(fixture(),{axis:'y',startGridId:'1',endGridId:'2',distance:0,lockBeyond:true}); } catch (error) { invalid=/positive/i.test(error.message); }
check('zero or negative grid spacing is rejected', invalid);
const yEdit = fixture();
Model.setGridDimension(yEdit,{axis:'y',startGridId:'1',endGridId:'2',distance:5500,lockBeyond:true});
check('Y-axis spacing edits update attached footing coordinates', yEdit.physicalElements.find(e=>e.id==='footC').y===5500);
check('Y-axis downstream fixed grid remains at its absolute coordinate', yEdit.grids.y.find(g=>g.id==='3').position===10000);

console.log(`Building grid dimension checks: ${pass} passed, 0 failed`);
