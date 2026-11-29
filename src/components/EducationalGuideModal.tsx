import { useEffect } from 'react';
import { BookOpen, Keyboard, ShieldCheck, X } from 'lucide-react';

interface EducationalGuideModalProps {
  isOpen: boolean;
  onClose: () => void;
  subjectName?: string;
  totalCards: number;
  lessonCount: number;
}

export function EducationalGuideModal({
  isOpen,
  onClose,
  subjectName = '歴史総合',
  totalCards,
  lessonCount,
}: EducationalGuideModalProps) {
  useEffect(() => {
    if (!isOpen) return;
    const onKeyDown = (e: KeyboardEvent) => {
      if (e.key === 'Escape') {
        e.preventDefault();
        onClose();
      }
    };
    window.addEventListener('keydown', onKeyDown);
    return () => window.removeEventListener('keydown', onKeyDown);
  }, [isOpen, onClose]);

  if (!isOpen) return null;

  return (
    <div
      role="dialog"
      aria-modal="true"
      aria-labelledby="educational-guide-title"
      data-testid="educational-guide-modal"
      className="fixed inset-0 z-50 flex items-center justify-center p-4 sm:p-6 bg-[#202124]/45 dark:bg-black/70 backdrop-blur-[2px]"
      onClick={(e) => {
        if (e.target === e.currentTarget) onClose();
      }}
    >
      <div className="w-full max-w-2xl max-h-[86dvh] flex flex-col rounded-2xl border border-[#E8EAE6] dark:border-[#2A2E35] bg-[#FFFFFF] dark:bg-[#1A1D22] text-[#202124] dark:text-[#F3F4F2] shadow-xl overflow-hidden animate-card-enter">
        {/* Header */}
        <div className="px-6 py-4 border-b border-[#E8EAE6] dark:border-[#2A2E35] flex items-center justify-between gap-4 shrink-0">
          <div>
            <p className="font-display text-[11px] font-bold tracking-[0.14em] uppercase text-[#245BDB] dark:text-[#8AB0F8]">
              EDUCATIONAL MATERIAL GUIDE
            </p>
            <h2
              id="educational-guide-title"
              className="font-display text-lg sm:text-xl font-extrabold tracking-tight text-[#202124] dark:text-[#F3F4F2]"
            >
              この教材について・利用ガイド
            </h2>
          </div>
          <button
            type="button"
            data-testid="educational-guide-close"
            aria-label="利用ガイドを閉じる"
            onClick={onClose}
            className="inline-flex items-center justify-center w-9 h-9 rounded-lg text-[#5F6368] hover:text-[#202124] hover:bg-[#F1F3EE] dark:text-[#9AA0A6] dark:hover:text-[#F3F4F2] dark:hover:bg-[#252932] transition-colors shrink-0"
          >
            <X className="w-4 h-4" aria-hidden="true" />
          </button>
        </div>

        {/* Scrollable Content */}
        <div className="px-6 py-5 overflow-y-auto space-y-6 text-sm leading-relaxed text-[#202124] dark:text-[#E5E7EB]">
          {/* Section 1: Purpose & Curriculum Scope */}
          <section className="space-y-2">
            <div className="flex items-center gap-2 text-[#245BDB] dark:text-[#8AB0F8]">
              <BookOpen className="w-4 h-4 shrink-0" aria-hidden="true" />
              <h3 className="font-display text-sm font-bold text-[#202124] dark:text-[#F3F4F2]">
                教材の目的と収録範囲
              </h3>
            </div>
            <p className="font-reading text-[#3C4043] dark:text-[#C4C7CE]">
              <strong>TYPLE（タイプル）</strong>は、中学生・高校生の定期考査対策や大学入試の基礎固めを目的とした
              <strong>複数科目対応の無料Web学習教材</strong>です。内蔵の「歴史総合」「英語（暗唱例文集）」に加え、CSV/TSVインポートやアプリ内エディタで理科・古文・英単語などの独自単元を追加でき、現在表示中の「
              <strong>{subjectName}</strong>」（全
              <span className="font-mono font-semibold tabular-nums">
                {lessonCount}
              </span>
              単元・
              <span className="font-mono font-semibold tabular-nums">
                {totalCards}
              </span>
              問）をキーボード入力による能動的想起（アクティブリコール）と間隔反復復習で効率よく定着させます。
            </p>
            <ul className="space-y-1.5 pl-4 list-disc text-xs sm:text-sm text-[#5F6368] dark:text-[#9AA0A6]">
              <li>
                <strong className="text-[#202124] dark:text-[#F3F4F2]">
                  科目別・単元別の正答率・定着管理：
                </strong>
                「全範囲」で横断的に演習した場合でも、回答結果は各問題が属する単元・章ごとに自動で集計され、棒グラフで正答率・定着度を確認できます。
              </li>
              <li>
                <strong className="text-[#202124] dark:text-[#F3F4F2]">
                  間隔反復（Anki式）復習と全科目合算の学習履歴：
                </strong>
                単元進捗と復習キューは科目別に管理しつつ、日別の学習量や連続学習日数は全科目合算で可視化されます（1〜2文字の軽微な誤タイプは記憶ミスに計上されません）。
              </li>
              <li>
                <strong className="text-[#202124] dark:text-[#F3F4F2]">
                  日本語ローマ字・英語センテンス両対応＆自作教材作成：
                </strong>
                日本語の一問一答・穴埋めに加え、英語の語間スペース入力や自作CSV/TSV教材の取り込みにも対応しています。
              </li>
            </ul>
          </section>

          {/* Section 2: School & Corporate Safety / Privacy */}
          <section className="space-y-2 pt-4 border-t border-[#E8EAE6] dark:border-[#2A2E35]">
            <div className="flex items-center gap-2 text-[#3D6E0A] dark:text-[#C7F36B]">
              <ShieldCheck className="w-4 h-4 shrink-0" aria-hidden="true" />
              <h3 className="font-display text-sm font-bold text-[#202124] dark:text-[#F3F4F2]">
                学校・企業ネットワークでの安全性とプライバシー保護
              </h3>
            </div>
            <p className="font-reading text-xs sm:text-sm text-[#3C4043] dark:text-[#C4C7CE]">
              学校のGIGAスクール端末（Chromebook・iPad・PC）や教育機関・企業のフィルタリング環境下でも安心してご利用いただける設計を採用しています。
            </p>
            <dl className="grid grid-cols-1 sm:grid-cols-2 gap-3 pt-1 text-xs">
              <div className="p-3 rounded-xl bg-[#F7F8F5] dark:bg-[#121417] border border-[#E8EAE6] dark:border-[#2A2E35] space-y-1">
                <dt className="font-bold text-[#202124] dark:text-[#F3F4F2]">
                  アカウント登録・個人情報不要
                </dt>
                <dd className="text-[#5F6368] dark:text-[#9AA0A6]">
                  氏名・メールアドレス・ログイン認証を一切求めず、すぐに学習を開始できます。
                </dd>
              </div>
              <div className="p-3 rounded-xl bg-[#F7F8F5] dark:bg-[#121417] border border-[#E8EAE6] dark:border-[#2A2E35] space-y-1">
                <dt className="font-bold text-[#202124] dark:text-[#F3F4F2]">
                  学習データの端末内完結
                </dt>
                <dd className="text-[#5F6368] dark:text-[#9AA0A6]">
                  学習履歴・正答率・設定はブラウザ内（localStorage）のみに保存され、外部サーバーへ送信しません。
                </dd>
              </div>
              <div className="p-3 rounded-xl bg-[#F7F8F5] dark:bg-[#121417] border border-[#E8EAE6] dark:border-[#2A2E35] space-y-1">
                <dt className="font-bold text-[#202124] dark:text-[#F3F4F2]">
                  広告・外部SNS・課金要素なし
                </dt>
                <dd className="text-[#5F6368] dark:text-[#9AA0A6]">
                  第三者広告、チャット・掲示板、課金機能、行動追跡スクリプトは含まれていません。
                </dd>
              </div>
              <div className="p-3 rounded-xl bg-[#F7F8F5] dark:bg-[#121417] border border-[#E8EAE6] dark:border-[#2A2E35] space-y-1">
                <dt className="font-bold text-[#202124] dark:text-[#F3F4F2]">
                  バックアップ・独自教材読込対応
                </dt>
                <dd className="text-[#5F6368] dark:text-[#9AA0A6]">
                  設定画面から学習記録のJSON保存・復元や、自作TSV問題集の読み込みが可能です。
                </dd>
              </div>
            </dl>
          </section>

          {/* Section 3: Keyboard Shortcuts */}
          <section className="space-y-2 pt-4 border-t border-[#E8EAE6] dark:border-[#2A2E35]">
            <div className="flex items-center gap-2 text-[#5F6368] dark:text-[#9AA0A6]">
              <Keyboard className="w-4 h-4 shrink-0" aria-hidden="true" />
              <h3 className="font-display text-sm font-bold text-[#202124] dark:text-[#F3F4F2]">
                主なキーボード操作
              </h3>
            </div>
            <div className="grid grid-cols-2 sm:grid-cols-3 gap-2 text-xs">
              {[
                { key: 'Space / Enter', desc: '演習開始・次の問題へ' },
                { key: 'Tab', desc: 'ヒント（頭文字・読み）表示' },
                { key: 'Esc', desc: '答え確認・モーダルを閉じる' },
                { key: 'Alt + 1〜4', desc: 'タイピング・復習・進捗・記録切替' },
                { key: 'Alt + L', desc: '授業範囲の選択を開く' },
                { key: 'Alt + D', desc: 'ライト／ダーク表示切替' },
              ].map((item) => (
                <div
                  key={item.key}
                  className="flex flex-col gap-0.5 px-3 py-2 rounded-lg bg-[#F7F8F5] dark:bg-[#121417] border border-[#E8EAE6] dark:border-[#2A2E35]"
                >
                  <kbd className="font-mono text-[11px] font-bold text-[#245BDB] dark:text-[#8AB0F8]">
                    {item.key}
                  </kbd>
                  <span className="text-[#5F6368] dark:text-[#9AA0A6]">
                    {item.desc}
                  </span>
                </div>
              ))}
            </div>
          </section>
        </div>

        {/* Footer */}
        <div className="px-6 py-3.5 border-t border-[#E8EAE6] dark:border-[#2A2E35] bg-[#F7F8F5]/70 dark:bg-[#121417]/60 flex items-center justify-between gap-4 shrink-0">
          <span className="text-xs text-[#5F6368] dark:text-[#9AA0A6]">
            区分：教育・学習支援（複数科目対応・{subjectName}）
          </span>
          <button
            type="button"
            onClick={onClose}
            className="px-4 py-2 rounded-xl bg-[#245BDB] hover:bg-[#1C4BB8] dark:bg-[#5B87F5] dark:hover:bg-[#4875E8] text-white dark:text-[#121417] text-xs font-bold transition-colors"
          >
            学習に戻る
          </button>
        </div>
      </div>
    </div>
  );
}
