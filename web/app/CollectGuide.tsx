'use client';
// 위키독스가 서버 주소를 막기 때문에, 내 브라우저가 페이지를 받아 보내는 북마크릿 안내 카드
import React, { useEffect, useRef, useState } from 'react';
import { buildBookmarklet } from '@/lib/collector';
import { loadSettings } from '@/lib/storage';
import { Btn, Card, Note } from './ui';

export function CollectGuide({ server, apiKey }: { server: string; apiKey: string }) {
  const linkRef = useRef<HTMLAnchorElement>(null);
  const [copied, setCopied] = useState(false);
  const code = buildBookmarklet(server, apiKey);
  const book = typeof window !== 'undefined' ? loadSettings().bookUrl : 'https://wikidocs.net';

  // React 는 javascript: 주소를 막으므로, 화면에 붙은 뒤 직접 넣습니다.
  useEffect(() => {
    linkRef.current?.setAttribute('href', code);
  }, [code]);

  const copy = async () => {
    try {
      await navigator.clipboard.writeText(decodeURIComponent(code.slice('javascript:'.length)));
      setCopied(true);
    } catch {
      setCopied(false);
    }
  };

  return (
    <Card tone="warn">
      <div style={{ fontWeight: 700, marginBottom: 6 }}>이제 위키독스에서 한 번 눌러 주세요</div>
      <Note text="위키독스가 서버 주소를 막아서, 내 브라우저가 페이지를 받아 서버로 보냅니다. (처음 한 번만 설치하면 됩니다)" />
      <ol style={{ margin: '10px 0', paddingLeft: 20, lineHeight: 1.7 }}>
        <li>아래 <b>「위키독스 PDF 받기」</b> 파란 버튼을 <b>북마크 막대로 끌어다 놓으세요.</b> (북마크 막대: Ctrl+Shift+B)</li>
        <li>아래 <b>위키독스 책 열기</b>로 책 페이지를 여세요.</li>
        <li>그 페이지에서 방금 만든 <b>북마크를 클릭</b>하세요. 진행 상자가 뜨면 끝날 때까지 탭을 열어 두세요.</li>
      </ol>
      <p style={{ margin: '8px 0' }}>
        <a
          ref={linkRef}
          href="#"
          onClick={(e) => { if (e.currentTarget.getAttribute('href') === '#') e.preventDefault(); }}
          style={{ display: 'inline-block', background: 'var(--primary)', color: '#fff', padding: '10px 16px', borderRadius: 10, fontWeight: 700, textDecoration: 'none' }}
        >
          위키독스 PDF 받기
        </a>
      </p>
      <Btn title="위키독스 책 열기" kind="secondary" onClick={() => window.open(book, '_blank', 'noopener')} />
      <Btn title={copied ? '복사했어요' : '스크립트 복사 (끌어다 놓기가 안 될 때)'} kind="ghost" onClick={copy} />
      <div className="note" style={{ marginTop: 6 }}>
        폰에서는 앱(APK)을 쓰는 게 가장 쉽습니다. 컴퓨터에서 안 될 때는 위키독스 페이지에서 F12 → 콘솔에 복사한 스크립트를 붙여 넣고 Enter 를 눌러도 됩니다.
      </div>
    </Card>
  );
}
