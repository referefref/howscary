(function(){
  var tb=document.querySelector('.topbar');
  function tbh(){ document.documentElement.style.setProperty('--tb', tb.offsetHeight+'px'); }
  tbh(); window.addEventListener('resize', tbh);
  // load each screenshot sheet only when it comes near the screen
  var px=[].slice.call(document.querySelectorAll('.px[data-bg]'));
  function load(el){ if(el.dataset.bg){ el.style.backgroundImage='url('+el.dataset.bg+')'; el.removeAttribute('data-bg'); } }
  if('IntersectionObserver' in window){
    var io=new IntersectionObserver(function(es){ es.forEach(function(e){ if(e.isIntersecting){ load(e.target); io.unobserve(e.target);} }); },{rootMargin:'600px'});
    px.forEach(function(el){ io.observe(el); });
  } else { px.forEach(load); }
  // a screenshot clicked (or Enter) fills the screen; again (or Escape) puts it back
  function toggle(fig){ var on=!fig.classList.contains('big'); document.querySelectorAll('.shot.big').forEach(function(f){f.classList.remove('big');}); if(on) fig.classList.add('big'); }
  document.addEventListener('click',function(e){ var p=e.target.closest('.shot'); if(p && (e.target.classList.contains('px')||p.classList.contains('big'))) toggle(p); });
  document.addEventListener('keydown',function(e){
    if(e.key==='Escape') document.querySelectorAll('.shot.big').forEach(function(f){f.classList.remove('big');});
    if(e.key==='Enter' && e.target.classList && e.target.classList.contains('px')) toggle(e.target.parentNode);
  });
  // filters for the big tables
  function norm(s){ return (s||'').toLowerCase(); }
  function filter(tableId, qId, sels, countId){
    var t=document.getElementById(tableId); if(!t) return;
    var rows=[].slice.call(t.tBodies[0].rows), q=document.getElementById(qId);
    var ss=sels.map(function(s){ return {el:document.getElementById(s[0]), attr:s[1]}; }).filter(function(s){return s.el;});
    var c=document.getElementById(countId);
    function run(){
      var words=norm(q&&q.value).split(/\s+/).filter(Boolean), shown=0;
      rows.forEach(function(r){
        var txt=norm(r.textContent), ok=words.every(function(w){return txt.indexOf(w)>=0;});
        ss.forEach(function(s){ var v=s.el.value; if(!v) return; var a=r.getAttribute(s.attr)||'';
          if(s.attr==='data-w'){ if(!(a===v || a==='Any time' || a==='Day or night')) ok=false; } else if(a!==v) ok=false; });
        r.style.display=ok?'':'none'; if(ok) shown++;
      });
      if(c) c.textContent=shown+' of '+rows.length;
    }
    if(q) q.addEventListener('input',run); ss.forEach(function(s){ s.el.addEventListener('change',run); }); run();
  }
  filter('colt','colq',[['colk','data-k'],['colw','data-w'],['colm','data-m']],'coln');
  filter('sect','secq',[['seck','data-k']],'secn');
  // (release R9) the monster gallery's filters; a link into a folded part opens it
  var mq=document.getElementById('monq'), mk=document.getElementById('monk'), me=document.getElementById('mone'), mn=document.getElementById('monn');
  if(mq){ var mons=[].slice.call(document.querySelectorAll('#monlist .mon'));
    function mrun(){ var words=norm(mq.value).split(/\s+/).filter(Boolean), shown=0;
      mons.forEach(function(m){ var txt=norm(m.textContent), ok=words.every(function(w){return txt.indexOf(w)>=0;});
        if(mk.value && m.dataset.k!==mk.value) ok=false; if(me.value && (' '+m.dataset.e+' ').indexOf(' '+me.value+' ')<0) ok=false;
        m.style.display=ok?'':'none'; if(ok) shown++; });
      document.querySelectorAll('#monlist .mongroup').forEach(function(g){ g.style.display=[].some.call(g.querySelectorAll('.mon'),function(m){return m.style.display!=='none';})?'':'none'; });
      mn.textContent=shown+' of '+mons.length; }
    mq.addEventListener('input',mrun); mk.addEventListener('change',mrun); me.addEventListener('change',mrun); mrun(); }
  function openTo(){ var id=decodeURIComponent(location.hash.slice(1)); if(!id) return; var el=document.getElementById(id); if(!el) return;
    var d=el.closest('details'); var any=false; while(d){ if(!d.open){ d.open=true; any=true; } d=d.parentElement && d.parentElement.closest('details'); }
    var bg=el.querySelector('.px[data-bg]'); if(bg) load(bg);
    if(any) setTimeout(function(){ el.scrollIntoView(); },30); }
  window.addEventListener('hashchange',openTo); openTo();
  var fq=document.getElementById('floorq');
  if(fq) fq.addEventListener('input',function(){ var w=norm(fq.value); document.querySelectorAll('#floorlist .floor').forEach(function(f){ f.style.display=(!w||norm(f.textContent).indexOf(w)>=0)?'':'none'; }); });
  var bq=document.getElementById('bossq');
  if(bq) bq.addEventListener('input',function(){ var w=norm(bq.value); document.querySelectorAll('#bosslist .boss').forEach(function(b){ b.style.display=(!w||b.dataset.q.indexOf(w)>=0||norm(b.textContent).indexOf(w)>=0)?'':'none'; }); });
  function simple(qid, sel){ var q=document.getElementById(qid); if(!q) return; q.addEventListener('input',function(){ var w=norm(q.value);
    document.querySelectorAll(sel).forEach(function(m){ m.style.display=(!w||norm(m.textContent).indexOf(w)>=0)?'':'none'; });
    document.querySelectorAll('#crelist details').forEach(function(d){ d.open=!!w && [].some.call(d.querySelectorAll('.mon'),function(m){return m.style.display!=='none';}); }); }); }
  simple('creq','#crelist .mon');
  // the search over the whole guide (guide-index.js: a title, what it is, where)
  document.querySelectorAll('.gsearch').forEach(function(box){
    var q=box.querySelector('.gq'), out=box.querySelector('.gres'), sel=-1;
    function flat(t){ return norm(t).normalize('NFD').replace(/[^a-z0-9 ]/g,''); }
    function run(){ var w=flat(q.value).split(/\s+/).filter(Boolean), hits=[]; sel=-1; out.textContent=''; if(!w.length){ out.hidden=true; return; }
      (window.GUIDE_INDEX||[]).forEach(function(e){ var t=flat(e[0]), all=t+' '+norm(e[1]); if(!w.every(function(x){return all.indexOf(x)>=0;})) return;
        hits.push([(t===w.join(' ')?0:t.indexOf(w[0])===0?1:(' '+t).indexOf(' '+w[0])>=0?2:3), e]); });
      hits.sort(function(a,b){ return a[0]-b[0]; });
      hits.slice(0,30).forEach(function(h){ var a=document.createElement('a'), k=document.createElement('i'); a.href=h[1][2]; a.appendChild(document.createTextNode(h[1][0])); k.textContent=h[1][1]; a.appendChild(k); out.appendChild(a); });
      if(!hits.length){ var p=document.createElement('p'); p.textContent='Nothing found. Try one word, like key or shark.'; out.appendChild(p); }
      out.hidden=false; }
    q.addEventListener('input',run); q.addEventListener('focus',function(){ if(q.value) run(); });
    q.addEventListener('keydown',function(e){ var as=out.querySelectorAll('a'); if(e.key==='Escape'){ out.hidden=true; return; }
      if(e.key==='ArrowDown'||e.key==='ArrowUp'){ e.preventDefault(); sel=Math.max(0,Math.min(as.length-1,sel+(e.key==='ArrowDown'?1:-1))); as.forEach(function(a,i){ a.classList.toggle('sel',i===sel); }); if(as[sel]) as[sel].scrollIntoView({block:'nearest'}); }
      if(e.key==='Enter' && as.length){ as[Math.max(0,sel)].click(); out.hidden=true; } });
    document.addEventListener('click',function(e){ if(!box.contains(e.target) || e.target.closest('.gres a')) out.hidden=true; });
  });
  var on=document.querySelector('.topbar nav a.on'); if(on){ var n=on.parentNode, r=on.getBoundingClientRect(), nr=n.getBoundingClientRect(); if(r.right>nr.right-20) n.scrollLeft+=r.left-nr.left-60; }
})();
