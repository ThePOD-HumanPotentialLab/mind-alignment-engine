(function(){
  var root=document.querySelector('.spot');if(!root)return;
  var slides=[].slice.call(root.querySelectorAll('.spot-slide'));
  var dots=[].slice.call(root.querySelectorAll('.spot-dot'));
  var i=0,timer=null,paused=false,DELAY=7000;
  var reduce=window.matchMedia&&window.matchMedia('(prefers-reduced-motion: reduce)').matches;
  function show(n){
    i=(n+slides.length)%slides.length;
    slides.forEach(function(s,k){var on=k===i;s.classList.toggle('on',on);s.setAttribute('aria-hidden',on?'false':'true');
      [].forEach.call(s.querySelectorAll('a'),function(a){a.tabIndex=on?0:-1});});
    dots.forEach(function(d,k){d.setAttribute('aria-current',k===i?'true':'false')});
  }
  function stop(){if(timer){clearInterval(timer);timer=null}}
  function start(){stop();if(reduce||paused||document.hidden)return;timer=setInterval(function(){show(i+1)},DELAY)}
  function pause(){paused=true;stop()}
  function resume(){paused=false;start()}
  dots.forEach(function(d,k){d.addEventListener('click',function(){show(k);start()})});
  var prev=root.querySelector('.spot-prev'),next=root.querySelector('.spot-next');
  if(prev)prev.addEventListener('click',function(){show(i-1);start()});
  if(next)next.addEventListener('click',function(){show(i+1);start()});
  root.addEventListener('mouseenter',pause);root.addEventListener('mouseleave',resume);
  root.addEventListener('focusin',pause);root.addEventListener('focusout',resume);
  var x0=null;
  root.addEventListener('touchstart',function(e){x0=e.touches[0].clientX;pause()},{passive:true});
  root.addEventListener('touchend',function(e){if(x0!==null){var dx=e.changedTouches[0].clientX-x0;if(Math.abs(dx)>50)show(i+(dx<0?1:-1))}x0=null;setTimeout(resume,4000)},{passive:true});
  document.addEventListener('visibilitychange',function(){document.hidden?stop():start()});
  show(0);start();
})();
