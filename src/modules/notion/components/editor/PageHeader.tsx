import React, { useState } from 'react';
import { Smile, Image as ImageIcon, Sparkles, X, Move } from 'lucide-react';
import { NotionPage } from '../../types/notion';
import { EmojiPicker } from '../ui/EmojiPicker';
import { CoverPicker } from '../ui/CoverPicker';

interface PageHeaderProps {
  page: NotionPage;
  onUpdate: (partial: Partial<NotionPage>) => void;
  onEnterTitle?: () => void;
  actions?: React.ReactNode;
}

export const PageHeader: React.FC<PageHeaderProps> = ({ page, onUpdate, onEnterTitle, actions }) => {
  const [showEmojiPicker, setShowEmojiPicker] = useState(false);
  const [showCoverPicker, setShowCoverPicker] = useState(false);
  const [isRepositioning, setIsRepositioning] = useState(false);

  const hasCover = !!page.cover;
  const hasIcon = !!page.icon;

  return (
    <div className={`relative mb-6 group/header nt-page-header ${page.databaseId ? 'nt-database-heading' : ''}`}>
      {/* Page Cover Image */}
      {hasCover && (
        <div className="relative w-full h-52 overflow-hidden group/cover">
          <img
            src={page.cover}
            alt="Page cover"
            style={{
              objectPosition: `center ${page.coverPosition ?? 50}%`,
            }}
            className="w-full h-full object-cover select-none"
          />

          {/* Cover Controls Bar */}
          <div className="absolute right-4 bottom-3 flex items-center gap-1.5 opacity-0 group-hover/cover:opacity-100 transition-opacity bg-black/60 backdrop-blur-xs px-2 py-1 rounded-md text-white text-xs">
            <button
              onClick={() => setShowCoverPicker(true)}
              className="px-2 py-1 rounded hover:bg-white/20 transition-colors"
            >
              Trocar capa
            </button>
            <button
              onClick={() => setIsRepositioning(!isRepositioning)}
              className="px-2 py-1 rounded hover:bg-white/20 transition-colors flex items-center gap-1"
            >
              <Move size={12} /> Reposicionar
            </button>
            <button
              onClick={() => onUpdate({ cover: undefined })}
              className="px-2 py-1 rounded hover:bg-white/20 transition-colors text-red-300 hover:text-red-200"
            >
              Remover
            </button>
          </div>

          {/* Reposition Slider */}
          {isRepositioning && (
            <div className="absolute inset-x-0 bottom-12 flex justify-center">
              <div className="bg-black/75 backdrop-blur-md px-4 py-2 rounded-full text-white text-xs flex items-center gap-3 shadow-lg">
                <span>Arraste para reposicionar:</span>
                <input
                  type="range"
                  min="0"
                  max="100"
                  value={page.coverPosition ?? 50}
                  onChange={(e) => onUpdate({ coverPosition: Number(e.target.value) })}
                  className="w-40 cursor-pointer accent-blue-500"
                />
                <button
                  onClick={() => setIsRepositioning(false)}
                  className="px-2 py-0.5 bg-blue-500 rounded text-xs hover:bg-blue-600 font-medium"
                >
                  Save
                </button>
              </div>
            </div>
          )}

          {/* Cover Picker Popover */}
          {showCoverPicker && (
            <CoverPicker
              onSelect={(coverUrl) => onUpdate({ cover: coverUrl })}
              onRemove={() => onUpdate({ cover: undefined })}
              onClose={() => setShowCoverPicker(false)}
            />
          )}
        </div>
      )}

      <div className="nt-page-inset nt-page-heading">
        <div className="nt-page-title-layout">
          <div className="nt-page-title-content">
        {/* Cover picker if cover wasn't present */}
        {!hasCover && showCoverPicker && (
          <div className="relative">
            <CoverPicker
              onSelect={(coverUrl) => onUpdate({ cover: coverUrl })}
              onRemove={() => onUpdate({ cover: undefined })}
              onClose={() => setShowCoverPicker(false)}
            />
          </div>
        )}

        <div className="nt-page-title-row">
        {/* Icon Picker & Badge */}
        {hasIcon && (
          <div className="relative shrink-0">
            <button
              onClick={() => setShowEmojiPicker(!showEmojiPicker)}
              className="group/icon nt-page-icon flex items-center justify-center rounded-md hover:bg-[var(--notion-hover)]"
              title="Trocar ícone"
            >
              <span>{page.icon}</span>
            </button>

            {showEmojiPicker && (
              <div className="absolute left-0 top-full z-50">
                <EmojiPicker
                  currentIcon={page.icon}
                  onSelect={(icon) => onUpdate({ icon })}
                  onClose={() => setShowEmojiPicker(false)}
                />
              </div>
            )}
          </div>
        )}

        {/* Missing icon trigger popover */}
        {!hasIcon && showEmojiPicker && (
          <div className="relative">
            <EmojiPicker
              onSelect={(icon) => onUpdate({ icon })}
              onClose={() => setShowEmojiPicker(false)}
            />
          </div>
        )}

        {/* Page Title */}
        <textarea
          value={page.title || ''}
          onChange={(e) => onUpdate({ title: e.target.value })}
          onKeyDown={(e) => {
            if (e.key === 'Enter') {
              e.preventDefault();
              if (onEnterTitle) onEnterTitle();
            }
          }}
          placeholder="Sem título"
          rows={1}
          className="nt-page-title-input w-full bg-transparent font-bold tracking-tight text-[var(--notion-text)] focus:outline-none resize-none placeholder-[var(--notion-text-muted)]/40 leading-tight"
          style={{ height: 'auto' }}
        />
        </div>
        {page.description !== undefined && <textarea rows={1} className="nt-page-description" aria-label="Descrição da página" placeholder="Descrição da página" value={page.description} onChange={event => onUpdate({ description: event.target.value })} />}
          </div>
          <div className="nt-page-actions">
            {actions}
            <details className="nt-page-decoration">
              <summary title="Ícone, capa e descrição" aria-label="Ícone, capa e descrição"><ImageIcon size={15} /></summary>
              <div className="nt-page-decoration-menu">
                {!hasIcon && <button type="button" onClick={() => setShowEmojiPicker(true)}><Smile size={14} /> Adicionar ícone</button>}
                {!hasCover && <button type="button" onClick={() => setShowCoverPicker(true)}><ImageIcon size={14} /> Adicionar capa</button>}
                {page.description === undefined
                  ? <button type="button" onClick={() => onUpdate({ description: '' })}>Adicionar descrição</button>
                  : <button type="button" onClick={() => onUpdate({ description: '' })}>Limpar descrição</button>}
              </div>
            </details>
          </div>
        </div>
      </div>
    </div>
  );
};
