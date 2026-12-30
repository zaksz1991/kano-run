export const ROUTES = `Sabon Gari|Kurmi Market|Hotoro|Panshekara|Kumbotso|Beirut Road|Zoo Road|Zaria Road|Sharada|Bompai|Nassarawa|Gyadi-Gyadi|Tarauni|Dala|Gwale|Fagge|Kofar Ruwa|Kofar Mata|Kofar Nassarawa|Challawa|Tokarawa|Ungogo|Wudil Road|Gwarzo Road|Katsina Road|BUK Gate|Aminu Kano Teaching Hospital|Murtala Muhammad Way|Ibrahim Taiwo Road|France Road|New Road|Gidan Murtala|Farm Centre|Naibawa|Yan Kaba|Rijiya|Kabuga|Rijiyar Zaki|Kundila|Hausawa|Ja’en|Kawaji|Dakata|Mariri|Badawa|Giginyu|Yankaba Market|Sheka|Dawakin Kudu Road|Airport Road|Kano Zoo|Emir’s Palace|Kofar Wambai|Kofar Dan Agundi|Sani Abacha Way|Bayero University|Gwarzo Junction|Kano City Centre|Dorayi|Tudun Wada|Goron Dutse|Jakara|Yakasai|Unguwa Uku|Rimin Kebe|Rano Road`.split('|').map((name,i)=>({id:`route-${i+1}`,name,district:name,baseFare:250+(i%6)*75,landmarks:[name,['market','junction','mosque','school','motor park','hospital'][i%6]],difficulty:1+(i%4)*.25}));
export const DRIVERS=[
{id:'ruffneck',name:'Ruffneck',blurb:'Good all-round driver. Faster, earns more, luckier.',speedMod:1.08,fareMult:1.12,capacityMod:0,damageTakenMod:.95,flags:{luck:1.12}},
{id:'baba',name:'Baba',blurb:'Veteran driver. Careful and takes less damage.',speedMod:.91,fareMult:1,capacityMod:0,damageTakenMod:.72,flags:{careful:true}},
{id:'mama',name:'Mama',blurb:'Steady driver with trusted passenger service.',speedMod:.96,fareMult:1.08,capacityMod:0,damageTakenMod:.8,flags:{trust:1.15}},
{id:'mayen-mata',name:'Mayen Mata',blurb:'Prioritises women passengers; bonus fare for women.',price:1400,speedMod:.97,fareMult:1.04,capacityMod:0,damageTakenMod:.92,flags:{womenBonus:1.3}},
{id:'uztaz',name:'Uztaz',blurb:'Measured driving, modest interactions, low scandal risk.',speedMod:.94,fareMult:1.03,capacityMod:0,damageTakenMod:.78,flags:{lowScandal:true}},
{id:'dan-yaro',name:'Dan Yaro',blurb:'Bold youth: quicker acceleration, riskier repairs.',price:2200,speedMod:1.13,fareMult:1.02,capacityMod:0,damageTakenMod:1.15,flags:{aggressive:true}},
{id:'radio-lover',name:'Radio Lover',blurb:'Radio fan with a small fare bonus.',price:1800,speedMod:1,fareMult:1.06,capacityMod:0,damageTakenMod:1,flags:{radioBonus:true}}
];
export const RADIO=[{name:'Vision FM',freq:'92.1'},{name:'Rahama Radio',freq:'97.3'},{name:'Freedom Radio',freq:'99.5'},{name:'Cool FM Kano',freq:'96.9'},{name:'Arewa Radio',freq:'93.1'},{name:'Express Radio Kano',freq:'90.3'},{name:'Kano Radio'},{name:'Kwankwasiyya Radio'},{name:'Igbo Radio'},{name:'Yoruba Radio'},{name:'Nigeria Radio'},{name:'RuffNeck Radio 1'},{name:'RuffNeck Radio 2'},{name:'RuffNeck Radio 3'},{name:'RuffNeck Radio 4'},{name:'RuffNeck Radio 5'},{name:'RuffNeck Radio 6'},{name:'RuffNeck Radio 7'}];
export const DIALECT={hausa:{greet:'Sannu! Ina za ka?',fare:'Ka rage farashin mana!',ok:'To, mu je.',fuel:'Man fetur ya kusa ƙarewa!',argue:'Yanzu wannan kuɗin ne?',thanks:'Nagode, Allah ya saka da alheri.'},yoruba:{greet:'Ẹ káàbọ̀! Ẹ n lọ síbo?',fare:'Ẹ jọ̀ọ́, dín owó kù!',ok:'Ó dáa, ẹ jẹ́ ká lọ.',fuel:'Epo ti fẹ́ tán!',argue:'Owó yìí kò tó o!',thanks:'Ẹ ṣé, ẹ kú iṣẹ́.'},igbo:{greet:'Nnọọ! Ebee ka ị na-aga?',fare:'Biko, belata ego!',ok:'Ọ dị mma, ka anyị gawa.',fuel:'Mmanụ ọkụ na-agwụ!',argue:'Ego a ezughị!',thanks:'Daalụ, i meela.'}};
export const MODES={career:{label:'Career',target:Infinity},timeAttack:{label:'Time Attack',target:3.5},fuel:{label:'Fuel Gauge Challenge',target:4},matchDrop:{label:'Match Drop',target:Infinity},potholes:{label:'Potholes Challenge',target:3},freeRoam:{label:'Free roam',target:Infinity}};
export const SAFE_SPEED_MISSION_KMH = 30;
export const MISSION_POOL=[
{id:'drops5',text:'Drop 5 passengers',target:5,key:'drops',reward:900},
{id:'board5',text:'Board 5 passengers',target:5,key:'boards',reward:700},
{id:'fares1500',text:'Earn ₦1,500 in fares',target:1500,key:'fares',reward:650},
{id:'matched3',text:'Complete 3 destination-matched drops',target:3,key:'matchedDrops',reward:850},
{id:'near3',text:'Near-miss traffic 3 times',target:3,key:'nearMisses',reward:500},
{id:'km2',text:'Drive 2 km',target:2,key:'distance',reward:600},
{id:'karota1',text:'Resolve a KAROTA checkpoint',target:1,key:'checkpoints',reward:800},
{id:'karota3',text:'Resolve 3 KAROTA checkpoints',target:3,key:'checkpoints',reward:1200},
{id:'fuel1',text:'Refill at a fuel pad',target:1,key:'refills',reward:450},
{id:'fuel2',text:'Refill fuel twice',target:2,key:'refills',reward:800},
{id:'vip1',text:'Board a VIP passenger',target:1,key:'vip',reward:750},
{id:'vip2',text:'Board 2 VIP passengers',target:2,key:'vip',reward:1100},
{id:'combo4',text:'Reach a 4x combo',target:4,key:'combo',reward:500},
{id:'combo8',text:'Reach an 8x combo',target:8,key:'combo',reward:950},
{id:'aishat',text:'Board Aishat and Hibba',target:1,key:'aishat',reward:1200},
{id:'streak3',text:'Keep a Match Drop streak of 3',target:3,key:'streak',reward:800},
{id:'near5',text:'Near-miss traffic 5 times',target:5,key:'nearMisses',reward:900},
{id:'safeSpeed',text:`Hold ${SAFE_SPEED_MISSION_KMH} km/h without a crash for 12 seconds`,target:12,key:'safeSpeedSeconds',reward:800},
{id:'cleanRoad',text:'Drive 1.5 km without a vehicle collision',target:1.5,key:'noCollisionKm',reward:850},
{id:'horn3',text:'Use the horn near traffic 3 times',target:3,key:'horns',reward:350},
{id:'richDrama',text:'Resolve a rich-man vehicle drama',target:1,key:'richDramas',reward:1000},
{id:'clean1',text:'Drive 1 km with condition above 80%',target:1,key:'cleanKm',reward:600},
{id:'endFuel',text:'End the run with at least 30% fuel',target:1,key:'endFuel',terminal:'fuel',threshold:30,reward:600},
{id:'endCondition',text:'End the run with 75% condition',target:1,key:'endCondition',terminal:'condition',threshold:75,reward:650},
{id:'potholesClean',text:'Finish 3 km with fewer than 8 pothole hits',target:1,key:'potholesClean',terminal:'cleanPotholes',distance:3,maxHits:8,reward:900}
];
export const ACHIEVEMENTS=[{id:'first-km',name:'First kilometre',test:s=>s.distance>=1},{id:'first-aishat',name:'Aishat & Hibba',test:s=>s.aishat>=1},{id:'first-gold',name:'Gold driver',test:s=>s.goldTimes>0},{id:'tribe-score',name:'Naija contender',test:s=>s.tribeSubmits>0}];
export const PROMOS=[{label:'RuffNeck Entertainment',url:'https://ruffneck-entertainment.vercel.app'},{label:'RuffNeck Learn',url:'https://ruffneck-lms.vercel.app'}];

export const PAINTS=[
{id:'gold',name:'Kano Gold',color:'#f5c542',price:0,blurb:'The classic Adaidaita Sahu'},
{id:'arewa-green',name:'Arewa Green',color:'#188b62',price:900,blurb:'Deep northern green'},
{id:'desert-red',name:'Desert Red',color:'#b94235',price:1400,blurb:'Market-road red'},
{id:'night-blue',name:'Night Blue',color:'#245a9a',price:1900,blurb:'Blue-hour finish'},
{id:'clean-white',name:'Clean White',color:'#ece8dc',price:2400,blurb:'Fresh paint, careful driver'},
{id:'royal-purple',name:'Royal Purple',color:'#7247a8',price:3200,blurb:'A standout custom paint'},
// The keke store: extra finishes bought with banked naira only (no real money). `store` puts them in the garage store, `collection` groups them.
{id:'kano-taxi',name:'Kano Taxi',color:'#ffe600',price:3000,store:true,collection:'Kano Taxi Pack',blurb:'Bright taxi yellow, seen from far'},
{id:'harmattan-sand',name:'Harmattan Sand',color:'#c9a66b',price:3600,store:true,collection:'Northern Heritage',blurb:'The dusty dry-season finish'},
{id:'indigo-dye-pit',name:'Indigo Dye-Pit',color:'#38368f',price:4200,store:true,collection:'Northern Heritage',blurb:'Deep indigo from the Kofar Mata dye pits'},
{id:'festival-orange',name:'Festival Orange',color:'#e8731a',price:4400,store:true,collection:'Festival Paints',blurb:'Bold colour for celebration days'},
{id:'durbar-crimson',name:'Durbar Crimson',color:'#9b1b30',price:4800,store:true,collection:'Festival Paints',blurb:'The colour of the Sallah durbar'},
{id:'sallah-teal',name:'Sallah Teal',color:'#0f8f8a',price:5200,store:true,collection:'Festival Paints',blurb:'Fresh Sallah-morning teal'},
{id:'golden-keke',name:'Golden Keke',color:'#d99a00',price:6500,store:true,collection:'Golden Keke',blurb:'A deep, rich gold finish'},
// Premium paints (Phase 8). Still bought with banked naira only. `premium` only labels them; it never changes how the keke drives.
{id:'kantin-kwari-magenta',name:'Kantin Kwari Magenta',color:'#b0206b',price:9500,store:true,premium:true,collection:'Textile Market',blurb:'Textile-market pink, loud and proud'},
{id:'ankara-lime',name:'Ankara Lime',color:'#9fc32b',price:9500,store:true,premium:true,collection:'Textile Market',blurb:'Fresh lime from the cloth stalls'},
{id:'zaria-copper',name:'Zaria Copper',color:'#8d4b24',price:11000,store:true,premium:true,collection:'Northern Heritage',blurb:'Warm copper, like a polished calabash'},
{id:'harbour-sky',name:'Harbour Sky',color:'#1aa7e0',price:12000,store:true,premium:true,collection:'Premium',blurb:'Clear-morning sky blue'}
];
// Finishing mission levels opens the garage. `level` is the mission level you must have reached
// (finishing level 1 takes you to level 2, so the first reward arrives after your first mission).
export const MISSION_UNLOCKS=[
{level:2,kind:'paint',id:'arewa-green'},
{level:4,kind:'paint',id:'desert-red'},
{level:6,kind:'driver',id:'radio-lover'},
{level:8,kind:'paint',id:'night-blue'},
{level:10,kind:'driver',id:'mayen-mata'},
{level:12,kind:'paint',id:'clean-white'},
{level:15,kind:'driver',id:'dan-yaro'},
{level:18,kind:'paint',id:'royal-purple'}
];
// MY LIFE (Life & Career, People & Relationships, family, jobs, skills) opens at this mission level.
// Settings stay reachable at every level.
export const LIFE_UNLOCK_LEVEL=5;
export const missionUnlockLevel=(kind,id)=>MISSION_UNLOCKS.find(u=>u.kind===kind&&u.id===id)?.level||0;
export const DAILY_MISSION_POOL=MISSION_POOL.filter(m=>['drops','boards','fares','matchedDrops','nearMisses','distance','checkpoints','refills','vip','combo','aishat','streak','richDramas','endFuel','endCondition','potholesClean'].includes(m.key));
