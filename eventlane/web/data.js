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
  ['Volunteer Skills Exchange','UKM','Community',-5,'Student Centre','A past demonstration event for viewing participation history.','Student Volunteers','10:00',50,35]
].map(([title, university, category, days, venue, description, association, time, capacity, occupied], index)=>({
  id:'event-'+index,title,university,category,date:offset(today,days),deadline:offset(today,days===0?0:days-1),venue,description,association,time,capacity,occupied,fee:0,eligibility:'All Malaysian university students',contact:'Demo organiser',status:'Published',history:[]
}));
const teammates = [
  {id:'amira',name:'Amira Tan',university:'UM',skills:'UI design, Figma, presentations',interest:'Design and hackathons'},
  {id:'danial',name:'Danial Lim',university:'UTM',skills:'Python, data analysis, prototyping',interest:'Technology and research'},
  {id:'nabila',name:'Nabila Roy',university:'UNIMAS',skills:'Event planning, photography, writing',interest:'Culture and community'},
  {id:'isaac',name:'Isaac Wong',university:'UMS',skills:'GIS, data visualisation, sustainability',interest:'Research and volunteering'}
];
