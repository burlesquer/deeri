// 릴리스 정보(latest.yml, latest-mac.yml)를 읽어 내려받기 버튼이 항상 최신 설치 파일을 가리키게 한다.
// 읽지 못하면 페이지에 적힌 기본값(Windows)과 "준비 중"(macOS)이 그대로 남는다.
(() => {
  'use strict';

  const FILE_NAME = /^[A-Za-z0-9][A-Za-z0-9._-]*$/;
  const VERSION = /^\d+\.\d+\.\d+(-[A-Za-z0-9.]+)?$/;

  const field = (text, name) => {
    const match = text.match(new RegExp(`^${name}:\\s*(.+)$`, 'm'));
    return match ? match[1].trim().replace(/^['"]|['"]$/g, '') : null;
  };

  /** 릴리스 정보에 적힌 파일 이름들. 이 페이지와 같은 폴더의 파일만 인정한다. */
  const fileNames = (text) =>
    [...text.matchAll(/^\s*-?\s*(?:url|path):\s*(.+)$/gm)]
      .map((match) => match[1].trim().replace(/^['"]|['"]$/g, ''))
      .filter((name) => FILE_NAME.test(name));

  const load = async (manifest) => {
    const response = await fetch(manifest, { cache: 'no-store' });
    if (!response.ok) throw new Error(`${manifest}: ${response.status}`);
    return response.text();
  };

  const point = (id, file) => {
    const link = document.getElementById(id);
    const label = document.getElementById(`${id}-file`);
    if (!link || !label) return;
    link.href = file;
    link.removeAttribute('aria-disabled');
    label.textContent = file;
  };

  load('latest.yml')
    .then((text) => {
      const version = field(text, 'version');
      const installer = fileNames(text).find((name) => name.toLowerCase().endsWith('.exe'));
      if (installer) point('dl-win', installer);
      if (version && VERSION.test(version)) {
        document.querySelectorAll('[data-version]').forEach((node) => {
          node.textContent = version;
        });
      }
    })
    .catch(() => undefined);

  load('latest-mac.yml')
    .then((text) => {
      const installer = fileNames(text).find((name) => name.toLowerCase().endsWith('.dmg'));
      if (installer) point('dl-mac', installer);
    })
    .catch(() => undefined);

  // 내려받기 버튼을 누르면 내려받기는 그대로 시작하고, 설치할 때 넘겨야 하는 경고 안내를 띄운다.
  const guideOnClick = (linkId, guideId) => {
    const link = document.getElementById(linkId);
    const guide = document.getElementById(guideId);
    if (!link || !guide || typeof guide.showModal !== 'function') return;
    link.addEventListener('click', () => {
      if (link.getAttribute('aria-disabled') === 'true' || guide.open) return;
      guide.showModal();
    });
    // 창 바깥(어두운 부분)을 눌러도 닫힌다.
    guide.addEventListener('click', (event) => {
      if (event.target === guide) guide.close();
    });
  };
  guideOnClick('dl-win', 'win-guide');
  guideOnClick('dl-mac', 'mac-guide');
})();
