export const fields = {
  name: 64, location: 90, category: 60, headline: 150, story: 850, menu: 1600,
  address: 170, hours: 220, phone: 32, booking: 500, menuLink: 500,
};
export const colors = ['#fff4da', '#ffb679', '#c9daae', '#ffc8c3', '#b9ddfe', '#ffffff'];
export const defaults = {
  name:'',location:'',category:'Restaurant',headline:'',story:'',menu:'',address:'',hours:'',
  phone:'',booking:'',menuLink:'',font:'editorial',color:colors[0],dark:32,align:'left',
  video:'',scene:'',sample:false,
};
export const sample = {
  ...defaults, sample:true, name:'Luma Trattoria',location:'Florence, Italy',category:'Italian restaurant',
  headline:'Handmade pasta, Tuscan wines, and long evenings in the heart of Florence.',
  story:'In our kitchen, the day begins with flour, eggs, and a wooden rolling pin. By evening, the room fills with the sound of glasses meeting and plates being passed across the table. Pull up a chair by the window and stay a little longer.',
  menu:'Crostini toscani | €9\nBurrata, figs & basil | €14\nPappardelle al ragù | €19\nRavioli with sage butter | €18\nBistecca alla fiorentina | €42\nTiramisù | €9',
  hours:'Tuesday – Sunday\n12 – 3 pm   /   6 – 11 pm',address:'Santo Spirito, Florence, Italy'
};
export const validID = id => typeof id==='string' && /^[a-f0-9]{32}$/.test(id);
export const httpURL = value => {
  try {
    const u = new URL(value);
    if (['https:', 'http:'].includes(u.protocol) && !u.username && !u.password) return u.href;
  } catch {}
  return '';
};
export function normalize(input={}) {
  if(!input || typeof input !== 'object') throw new TypeError('Expected business details');
  const data={...defaults};
  for(const [k,n] of Object.entries(fields)) if(typeof input[k]==='string') data[k]=input[k].trim().slice(0,n);
  for(const k of ['booking','menuLink']) data[k]=httpURL(data[k]);
  if (['editorial','classic','modern'].includes(input.font)) data.font=input.font;
  if (input.align==='center') data.align='center';
  if (colors.includes(input.color)) data.color=input.color;
  if (Number.isFinite(input.dark)) data.dark=Math.max(10,Math.min(input.dark,75));
  for(const k of ['video','scene']) if(validID(input[k])) data[k]=input[k];
  data.sample=!data.video && input.sample===true;
  return data;
}
