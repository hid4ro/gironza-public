import { useState } from 'react';
import { resetSavedData } from '../storage';
import { WORK_PAGE_URL } from '../mode';
import './strip.css';
import './layout.css';

export function DemoStrip() {
  const [resetting, setResetting] = useState(false);
  async function reset() {
    setResetting(true);
    try {
      await resetSavedData();
    } catch {
      setResetting(false);
      window.alert('保存データを消去できませんでした。');
    }
  }

  return (
    <aside className="demo-strip">
      <span>サンプルのデータで動くデモです</span>
      <div className="demo-actions">
        <button id="demo-reset" type="button" disabled={resetting} onClick={reset}>最初の状態に戻す</button>
        <a href={WORK_PAGE_URL} target="_top">作品の説明へ</a>
      </div>
    </aside>
  );
}
