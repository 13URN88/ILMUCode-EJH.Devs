const campuses = [
  ['USM','Universiti Sains Malaysia','Penang',100.301,5.357],
  ['UKM','Universiti Kebangsaan Malaysia','Selangor',101.782,2.921],
  ['UTM','Universiti Teknologi Malaysia','Johor',103.637,1.559],
  ['UNIMAS','Universiti Malaysia Sarawak','Sarawak',110.455,1.464],
  ['UMS','Universiti Malaysia Sabah','Sabah',116.114,6.035],
  ['UM','Universiti Malaya','Kuala Lumpur',101.655,3.121],
  ['UTP','Universiti Teknologi PETRONAS','Perak',100.979,4.386]
];
const categories = ['Technology','Career','Culture','Community','Sports','Research'];
const colors = {'Technology':'#5939a4','Career':'#145e64','Culture':'#863f68','Community':'#3b583e','Sports':'#824d2a','Research':'#3c4f80'};
const dateFormat = new Intl.DateTimeFormat('en-CA',{timeZone:'Asia/Kuala_Lumpur',year:'numeric',month:'2-digit',day:'2-digit'});
const displayDate = new Intl.DateTimeFormat('en-MY',{weekday:'short',day:'numeric',month:'short',year:'numeric',timeZone:'UTC'});
const today = dateFormat.format(new Date());
function offset(day, amount) {
  const date = new Date(day+'T12:00:00Z');
  date.setUTCDate(date.getUTCDate()+amount);
  return date.toISOString().slice(0,10);
}
const dateText = day => displayDate.format(new Date(day+'T12:00:00Z'));
const campus = code => campuses.find(item=>item[0]===code);
const initialEvents = [
  ['Build for Tomorrow','UKM','Technology',0,'Dewan Canselor Tun Abdul Razak','Build a small campus sustainability solution with students from across Malaysia.','Campus Innovation Lab','10:00',80,31],
  ['Northern Career Exchange','USM','Career',3,'Dewan Tuanku Syed Putra','Meet graduate recruiters and take part in practical CV review sessions.','Career Development Club','09:30',120,64],
  ['Borneo Arts Weekend','UNIMAS','Culture',5,'DeTAR Putra','Explore student performances, craft demonstrations and a collaborative mural.','Student Arts Collective','11:00',100,72],
  ['Code the Coast','UMS','Technology',7,'UMS Computer Lab','Prototype an interactive tool for a coastal conservation challenge.','Tech Society','10:00',48,18],
  ['Southern Campus Relay','UTM','Sports',10,'Stadium Azman Hashim','Join a mixed-university relay team for a day of campus athletics.','Athletics Club','08:00',56,21],
  ['Research in Three Minutes','UM','Research',12,'Dewan Tunku Canselor','Watch student researchers explain their projects and meet potential collaborators.','Research Society','14:00',80,24],
  ['Green Campus Field Day','UTP','Community',15,'Chancellor Complex','Join practical conservation and environmental data collection activities.','Green Campus Society','09:00',40,40],
  ['ILMUCode Hackathon','UKM','Technology',2,'FTSM Seminar Room','Build and pitch a working software prototype with a multidisciplinary student team.','Entrepreneurship Club','15:00',30,8],
  ['Volunteer Skills Exchange','UKM','Community',-5,'Student Centre','A past demonstration event for viewing participation history.','Student Volunteers','10:00',50,35],
  ['AI Study Jam','UKM','Technology',6,'FTSM Learning Lab','Hands-on session covering practical machine learning notebooks for beginners.','Tech Society','13:00',60,22],
  ['UKM Debate Open Night','UKM','Community',9,'Dewan Seri Bendahara','Watch competitive debates and join the open floor round with student judges.','Debate Union','17:30',70,25],
  ['Penang Data Bootcamp','USM','Technology',6,'USM Computing Lab','A one-day sprint through spreadsheets, Python basics and a mini dashboard build.','Data Science Club','09:00',45,30],
  ['USM Campus Film Night','USM','Culture',11,'Padang Kawad','Outdoor screening of student short films followed by a Q&A with the directors.','Film Society','20:00',150,90],
  ['Petroleum Tech Talk','UTP','Career',8,'UTP Auditorium','Industry engineers share graduate pathways and review student resumes on the spot.','Career Centre','14:00',90,41],
  ['UTP Sustainability Walk','UTP','Community',13,'UTP Green Loop','A guided campus walk mapping energy use and collecting tree health data.','Green Campus Society','08:30',35,12],
  ['Johor Startup Night','UTM','Career',13,'UTM Innovation Hub','Founders from Johor pitch internships and part-time roles to student teams.','Entrepreneurship Club','18:00',80,33],
  ['UTM Futsal Friendly','UTM','Sports',4,'Sports Complex Court 2','Casual mixed-university futsal matches, all skill levels welcome.','Futsal Club','16:00',40,28],
  ['Borneo Research Symposium','UNIMAS','Research',9,'UNIMAS Conference Hall','Student posters on biodiversity, heritage and community research across Borneo.','Research Society','09:30',120,55],
  ['Sarawak Cultural Craft Workshop','UNIMAS','Culture',15,'DeTAR Putra Foyer','Learn traditional beadwork and weaving techniques from local student artisans.','Student Arts Collective','10:00',40,16],
  ['Sabah Beach Cleanup','UMS','Community',4,'UMS Beachfront','Join a morning cleanup dive and coastal survey with equipment provided.','Marine Society','07:30',60,44],
  ['UM Tech Futures Fair','UM','Career',7,'Dewan Tunku Canselor','Meet employers from across Malaysia and join same-day interview slots.','Career Development Club','10:00',200,120],
  ['UM Open Mic Evening','UM','Culture',10,'Faculty of Arts Lawn','Poetry, music and stand-up from student performers under the evening lights.','Arts Club','19:00',90,47]
].map(([title, university, category, days, venue, description, association, time, capacity, occupied], index)=>({
  id:'event-'+index,title,university,category,date:offset(today,days),deadline:offset(today,days===0?0:days-1),venue,description,association,time,capacity,occupied,fee:0,eligibility:'All Malaysian university students',contact:'Demo organiser',status:'Published',history:[]
}));
const teammates = [
  {id:'amira',name:'Amira Tan',university:'UM',skills:'UI design, Figma, presentations',interest:'Design and hackathons'},
  {id:'danial',name:'Danial Lim',university:'UTM',skills:'Python, data analysis, prototyping',interest:'Technology and research'},
  {id:'nabila',name:'Nabila Roy',university:'UNIMAS',skills:'Event planning, photography, writing',interest:'Culture and community'},
  {id:'isaac',name:'Isaac Wong',university:'UMS',skills:'GIS, data visualisation, sustainability',interest:'Research and volunteering'}
];
