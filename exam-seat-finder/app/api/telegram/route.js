import { timingSafeEqual } from 'node:crypto';
import { getSql, ensureSchema } from '@/lib/db';
import { parseWorkbook } from '@/lib/telegram-parser';
import { normalizeAdmission } from '@/lib/text';
export const runtime='nodejs';
export const maxDuration=60;
const ok=()=>new Response('OK');
const equal=(a,b)=>{const x=Buffer.from(a||''),y=Buffer.from(b||'');return !!y.length&&x.length===y.length&&timingSafeEqual(x,y)};
async function tg(method,data){const r=await fetch(`https://api.telegram.org/bot${process.env.TELEGRAM_BOT_TOKEN}/${method}`,{method:'POST',headers:{'Content-Type':'application/json'},body:JSON.stringify(data)});const j=await r.json();if(!j.ok)throw Error('Telegram request failed');return j.result;}
const menu=[[['📤 Upload Seating Plan','upload']],[['🔍 Find Student','search'],['📊 Statistics','stats']],[['📅 Manage Exams','dates'],['📜 Upload History','history']],[['🔒 End Admin Session','lock']]];
const back=[[['↩ Main Menu','home']]];
const markup=rows=>({inline_keyboard:rows.map(row=>row.map(([text,callback_data])=>({text,callback_data,...(['lock','confirmdelete'].includes(callback_data)||callback_data.startsWith('delete:')?{style:'danger'}:callback_data==='publish'?{style:'success'}:['upload','search'].includes(callback_data)?{style:'primary'}:{})})))});
const esc=v=>String(v??'—').replace(/&/g,'&amp;').replace(/</g,'&lt;').replace(/>/g,'&gt;');
const today=()=>new Intl.DateTimeFormat('en-CA',{timeZone:'Asia/Kolkata',year:'numeric',month:'2-digit',day:'2-digit'}).format(new Date());
const niceDate=d=>new Intl.DateTimeFormat('en-IN',{weekday:'long',day:'numeric',month:'long',year:'numeric',timeZone:'UTC'}).format(new Date(d+'T00:00:00Z'));

async function schema(sql){await ensureSchema(sql);await sql`CREATE TABLE IF NOT EXISTS tg_admin (id text PRIMARY KEY, expires timestamptz, mode text NOT NULL DEFAULT '', pending jsonb, failures integer NOT NULL DEFAULT 0, blocked_until timestamptz)`;await sql`CREATE TABLE IF NOT EXISTS tg_upload_history (id bigserial PRIMARY KEY, exam_date date, filename text, records integer, created_at timestamptz DEFAULT now())`;await sql`CREATE TABLE IF NOT EXISTS tg_updates (id bigint PRIMARY KEY, created_at timestamptz DEFAULT now())`;}
async function readFile(id){const f=await tg('getFile',{file_id:id});if(!f.file_path||f.file_size>19000000)throw Error('File exceeds supported size');const r=await fetch(`https://api.telegram.org/file/bot${process.env.TELEGRAM_BOT_TOKEN}/${f.file_path}`);if(!r.ok)throw Error('File download failed');const b=await r.arrayBuffer();if(b.byteLength>19000000)throw Error('File too large');return parseWorkbook(b);}
function validDate(d){return /^\d{4}-\d{2}-\d{2}$/.test(d||'')&&Number.isFinite(Date.parse(d))&&new Date(d).toISOString().slice(0,10)===d;}
export async function POST(req){
 if(!equal(req.headers.get('x-telegram-bot-api-secret-token'),process.env.TELEGRAM_WEBHOOK_SECRET))return new Response('Forbidden',{status:403});
 const u=await req.json(), q=u.callback_query,m=q?.message||u.message, from=q?.from||m?.from;
 if(!m||m.chat.type!=='private'||!from)return ok();
 const id=String(from.id),chat=m.chat.id,txt=m.text||'';
 const send=(text,rows=[],html=false)=>tg('sendMessage',{chat_id:chat,text,...(html?{parse_mode:'HTML'}:{}),reply_markup:markup(rows)});
 const edit=async(text,rows=[],html=false)=>{if(q){try{return await tg('editMessageText',{chat_id:chat,message_id:m.message_id,text,...(html?{parse_mode:'HTML'}:{}),reply_markup:markup(rows)})}catch{}}return send(text,rows,html)};
 const del=()=>tg('deleteMessage',{chat_id:chat,message_id:m.message_id}).catch(()=>{});
 if(!q&&txt==='/start'){await send('👋 Welcome to GU Exam Seat Finder!\nhttps://exam-seat-finder-gu.vercel.app');return ok();}
 if(id!==process.env.TELEGRAM_ADMIN_ID)return ok();
 let sql;
 try{
 sql=getSql();await schema(sql);
 const claim=await sql`INSERT INTO tg_updates(id) VALUES (${u.update_id}) ON CONFLICT DO NOTHING RETURNING id`;if(!claim.length)return ok();
 await sql`INSERT INTO tg_admin(id) VALUES (${id}) ON CONFLICT DO NOTHING`;
 const [s]=await sql`SELECT *, expires>now() AS active, blocked_until>now() AS blocked FROM tg_admin WHERE id=${id}`;
 if(q)await tg('answerCallbackQuery',{callback_query_id:q.id}).catch(()=>{});
 const mode=async(v,p=null)=>sql`UPDATE tg_admin SET mode=${v},pending=${p?JSON.stringify(p):null}::jsonb WHERE id=${id}`;
 const student=async(adm,old=false,page=0)=>{
 const day=today(); const offset=page*5;
 const [profile]=await sql`SELECT name,program,sem FROM exam_seats WHERE admission_no=${adm} ORDER BY exam_date DESC LIMIT 1`;
 const nav=[[['🔍 Search Another Student','search']],...back];
 if(!profile){await edit('<b>📭 STUDENT NOT FOUND</b>\nNo examination records match this admission number.',nav,true);return;}
 const [counts]=await sql`SELECT count(*) FILTER (WHERE exam_date < ${day}::date) AS old,count(*) FILTER (WHERE exam_date >= ${day}::date) AS upcoming FROM exam_seats WHERE admission_no=${adm}`;
 const rows=old?await sql`SELECT exam_date::text AS d,shift,shift_time,sub_code,room_no,seat_no FROM exam_seats WHERE admission_no=${adm} AND exam_date < ${day}::date ORDER BY exam_date DESC,shift,sub_code,room_no,seat_no LIMIT 5 OFFSET ${offset}`:await sql`SELECT exam_date::text AS d,shift,shift_time,sub_code,room_no,seat_no FROM exam_seats WHERE admission_no=${adm} AND exam_date >= ${day}::date ORDER BY exam_date,shift,sub_code,room_no,seat_no LIMIT 5 OFFSET ${offset}`;
 let text=`<b>✓ STUDENT FOUND</b>\n<b>${esc(profile.name)}</b>\n<code>${esc(adm)}</code>\n${esc(profile.program)} · Sem ${esc(profile.sem)}\n━━━━━━━━━━━━━━\n<b>${old?'📚 PREVIOUS EXAMINATIONS':'🟢 CURRENT &amp; UPCOMING EXAMS'}</b>\n`;
 if(!rows.length)text+=old?'\nNo previous examination records.':'\nNo current or future examination details available.';
 for(const r of rows)text+=`\n<b>${esc(niceDate(r.d))}</b>${r.d===day?' · TODAY':''}\nSubject code: <b>${esc(r.sub_code)}</b>\n🕒 <b>${esc(r.shift)}</b> ${esc(r.shift_time)}\nRoom: <b>${esc(r.room_no)}</b>  |  Seat: <b>${esc(r.seat_no)}</b>\n`;
 const total=Number(old?counts.old:counts.upcoming);const buttons=[];const pages=[];if(page>0)pages.push(['‹ Previous',`stu:${old?1:0}:${page-1}:${adm}`]);if(offset+5<total)pages.push(['Next ›',`stu:${old?1:0}:${page+1}:${adm}`]);if(pages.length)buttons.push(pages);
 if(old)buttons.push([['← Current & Upcoming',`stu:0:0:${adm}`]]);else if(Number(counts.old)>0)buttons.push([[`📚 View Previous Exams (${counts.old})`,`stu:1:0:${adm}`]]);
 await edit(text,[...buttons,...nav],true);
 };
 const home=()=>edit('<b>⚡ EXAM SEAT FINDER</b>\n<i>ADMINISTRATION CONSOLE</i>\n━━━━━━━━━━━━━━\nWelcome back, <b>Admin!</b>\n🟢 Secure session active\n\nChoose an action below.',menu,true);
 if(!q&&txt===(process.env.TELEGRAM_ADMIN_COMMAND||'/admin')){await del();if(s.blocked)return ok();await sql`UPDATE tg_admin SET expires=NULL,mode='password',pending=NULL WHERE id=${id}`;await send('🔐 Enter your admin password.');return ok();}
 if(!q&&s.mode==='password'&&txt){await del();if(s.blocked)return ok();if(!equal(txt,process.env.TELEGRAM_ADMIN_PASSWORD)){await sql`UPDATE tg_admin SET failures=failures+1,blocked_until=CASE WHEN failures+1>=5 THEN now()+interval '15 minutes' ELSE NULL END,mode=CASE WHEN failures+1>=5 THEN '' ELSE 'password' END WHERE id=${id}`;await send('Incorrect password.');return ok();}await sql`UPDATE tg_admin SET expires=now()+interval '30 minutes',mode='',failures=0,blocked_until=NULL WHERE id=${id}`;await home();return ok();}
 if(!s.active){if(q)await edit('🔒 Session expired.');return ok();}
 await sql`UPDATE tg_admin SET expires=now()+interval '30 minutes' WHERE id=${id}`;
 if(q){const a=q.data;
 if(a.startsWith('stu:')){const match=/^stu:([01]):(\d{1,5}):([A-Z0-9-]{5,40})$/i.exec(a);if(match)await student(match[3],match[1]==='1',Number(match[2]));}
 else if(a==='home'){await mode('');await home();}
 else if(a==='lock'){await sql`UPDATE tg_admin SET expires=NULL,mode='',pending=NULL WHERE id=${id}`;await edit('🔒 Session locked.');}
 else if(a==='upload'){await mode('upload');await edit('📤 Send or forward an XLS/XLSX file.',back);}
 else if(a==='search'){await mode('search');await edit('<b>🔍 FIND STUDENT</b>\n━━━━━━━━━━━━━━\nEnter the student’s admission number to view current and upcoming examinations.',back,true);}
 else if(a==='dates'){const rows=await sql`SELECT exam_date::text AS d,count(*) AS n FROM exam_seats GROUP BY exam_date ORDER BY exam_date DESC LIMIT 30`;await edit('📅 Exam dates', [...rows.map(r=>[[`${r.d} · ${r.n} records`,`date:${r.d}`]]),...back]);}
 else if(a.startsWith('date:')){const d=a.slice(5);if(!validDate(d))return ok();const rows=await sql`SELECT shift,count(*) AS n FROM exam_seats WHERE exam_date=${d} GROUP BY shift ORDER BY shift`;await edit(`${d}\n${rows.map(r=>`${r.shift}: ${r.n}`).join('\n')}`,[[['🗑 Delete',`delete:${d}`],['🔄 Replace','upload']],...back]);}
 else if(a.startsWith('delete:')){const d=a.slice(7);if(!validDate(d))return ok();await mode('delete',{date:d});await edit(`Delete ALL records for ${d}?`,[[['Confirm deletion','confirmdelete']],...back]);}
 else if(a==='confirmdelete'&&s.mode==='delete'&&validDate(s.pending?.date)){await sql`DELETE FROM exam_seats WHERE exam_date=${s.pending.date}`;await mode('');await edit('Deleted.',back);}
 else if(a==='stats'){const [r]=await sql`SELECT count(*) AS records,count(DISTINCT admission_no) AS students,count(DISTINCT exam_date) AS dates FROM exam_seats`;await edit(`📊 Database statistics\nRecords: ${r.records}\nUnique students: ${r.students}\nExam dates: ${r.dates}\nWebsite visitor tracking not configured.`,back);}
 else if(a==='history'){const rows=await sql`SELECT exam_date::text AS d,filename,records FROM tg_upload_history ORDER BY id DESC LIMIT 15`;await edit('📜 Bot upload history\n'+(rows.map(r=>`${r.d}: ${r.records} records · ${r.filename}`).join('\n')||'No uploads yet'),back);}
 else if(a==='publish'&&s.mode==='confirm'&&s.pending){const p=s.pending;const claim=await sql`UPDATE tg_admin SET mode='processing',pending=NULL WHERE id=${id} AND mode='confirm' RETURNING id`;if(!claim.length)return ok();await edit('⏳ Processing upload...');const parsed=await readFile(p.file);if(!validDate(p.date)||parsed.detectedDate&&parsed.detectedDate!==p.date)throw Error('Date mismatch');const rows=parsed.rows;const batches=[];for(let i=0;i<rows.length;i+=500){const data=JSON.stringify(rows.slice(i,i+500));batches.push(sql`INSERT INTO exam_seats(exam_date,shift,shift_time,admission_no,enrollment_no,name,program,sem,sec,sub_code,room_no,seat_no) SELECT ${p.date}::date,shift,shift_time,admission_no,enrollment_no,name,program,sem,sec,sub_code,room_no,seat_no FROM jsonb_to_recordset(${data}::jsonb) AS x(shift text,shift_time text,admission_no text,enrollment_no text,name text,program text,sem text,sec text,sub_code text,room_no text,seat_no text)`);}await sql.transaction([sql`SELECT pg_advisory_xact_lock(hashtext(${p.date}))`,sql`DELETE FROM exam_seats WHERE exam_date=${p.date}`,...batches,sql`INSERT INTO tg_upload_history(exam_date,filename,records) VALUES (${p.date},${p.name},${rows.length})`]);await mode('');await edit(`✅ Published ${rows.length} records for ${p.date}.`,back);}
 return ok();}
 if(m.document&&s.mode==='upload'){const d=m.document;if(!/\.xlsx?$/i.test(d.file_name||'')||d.file_size>19000000){await send('Send an XLS/XLSX file under 19 MB.',back);return ok();}await send('⏳ Validating workbook...');const p=await readFile(d.file_id);const pending={file:d.file_id,name:d.file_name,date:p.detectedDate};if(!validDate(p.detectedDate)){await mode('dateinput',pending);await send('Enter exam date as YYYY-MM-DD.',back);return ok();}await mode('confirm',pending);const [r]=await sql`SELECT count(*) AS n FROM exam_seats WHERE exam_date=${p.detectedDate}`;await send(`📋 ${p.detectedDate}\nRecords: ${p.rows.length}\nUnique students: ${new Set(p.rows.map(x=>x.admission_no)).size}\n${Object.entries(p.counts).map(([k,v])=>`${k}: ${v}`).join('\n')}\nDuplicate warnings: ${p.duplicates.length}\nExisting records to replace: ${r.n}`,[[['Confirm upload','publish']],...back]);}
 else if(s.mode==='dateinput'&&txt&&validDate(txt)){const p={...s.pending,date:txt};const parsed=await readFile(p.file);await mode('confirm',p);await send(`Date: ${txt}\nRecords: ${parsed.rows.length}\nExisting records for this date will be replaced.`,[[['Confirm upload','publish']],...back]);}
 else if(s.mode==='search'&&txt){const adm=normalizeAdmission(txt);if(adm.length<5||adm.length>40){await send('Please enter a valid admission number.',back);return ok();}await mode('');await student(adm,false,0);}
 return ok();
 }catch{if(sql)await sql`UPDATE tg_admin SET mode='',pending=NULL WHERE id=${id} AND mode='processing'`.catch(()=>{});await send('Operation failed. Check configuration or retry. If uploading, check exam dates before retrying.',back).catch(()=>{});return ok();}
}
