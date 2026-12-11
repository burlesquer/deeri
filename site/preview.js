// 화면 미리보기: 커서가 메뉴 칸을 차례로 누르고, 누른 화면이 가운데로 오도록 띠가 밀린다.
// 방문자가 칸을 누르면 자동 재생을 멈춘다. 움직임을 줄이도록 설정한 기기에서는 자동 재생을 하지 않는다.
(() => {
  'use strict';
  const demo = document.getElementById('demo');
  const strip = document.getElementById('strip');
  const cursor = document.getElementById('cursor');
  const play = document.getElementById('play');
  const tabs = [...demo.querySelectorAll('.tab')];
  const cards = [...strip.querySelectorAll('.card')];
  const still = window.matchMedia('(prefers-reduced-motion: reduce)').matches;
  let current = 0;
  let running = !still;
  let timer = 0;

  // 고른 화면이 가운데에 오도록 띠를 민다. 양 끝에서는 빈칸이 생기지 않는 만큼만.
  const show = (index) => {
    current = index;
    const card = cards[0].offsetWidth;
    const gap = parseFloat(getComputedStyle(strip).columnGap);
    const view = strip.parentElement.clientWidth;
    const total = cards.length * card + (cards.length - 1) * gap + 8; // 8: 그림자 폭
    const wanted = index * (card + gap) - (view - card) / 2;
    const offset = Math.max(0, Math.min(wanted, total - view));
    strip.style.transform = `translateX(${-Math.round(offset)}px)`;
    tabs.forEach((tab, i) => tab.setAttribute('aria-selected', String(i === index)));
    cards.forEach((card, i) => card.classList.toggle('on', i === index));
  };

  const moveCursorTo = (tab) => {
    const box = demo.getBoundingClientRect();
    const target = tab.getBoundingClientRect();
    cursor.style.transform = `translate(${target.left - box.left + target.width / 2}px, ${target.top - box.top + target.height / 2}px)`;
  };

  // 커서가 다음 칸으로 가서 누르고, 화면이 넘어간다.
  const tick = () => {
    if (!running) return;
    const next = (current + 1) % tabs.length;
    moveCursorTo(tabs[next]);
    timer = setTimeout(() => {
      cursor.classList.add('click');
      tabs[next].classList.add('press');
      show(next);
      timer = setTimeout(() => {
        cursor.classList.remove('click');
        tabs[next].classList.remove('press');
        timer = setTimeout(tick, 1800);
      }, 350);
    }, 900);
  };

  const setRunning = (on) => {
    running = on;
    clearTimeout(timer);
    play.textContent = on ? '멈춤' : '자동 재생';
    play.setAttribute('aria-pressed', String(on));
    cursor.style.opacity = on ? '1' : '0';
    if (on) timer = setTimeout(tick, 600);
  };

  tabs.forEach((tab, i) => tab.addEventListener('click', () => { setRunning(false); show(i); }));
  play.addEventListener('click', () => setRunning(!running));
  window.addEventListener('resize', () => show(current));
  if (still) play.hidden = true;
  show(0);
  moveCursorTo(tabs[0]);
  setRunning(running);
})();
