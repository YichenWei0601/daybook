import { useState, type KeyboardEvent } from 'react';
import { X } from 'lucide-react';
import { addTags } from '../lib/format';
import { usePrefs } from '../lib/prefs';

interface TagInputProps {
  tags: string[];
  onChange: (tags: string[]) => void;
}

export function TagInput({ tags, onChange }: TagInputProps) {
  const { t } = usePrefs();
  const [input, setInput] = useState('');

  function commit(raw = input) {
    const next = addTags(tags, raw);
    if (next.length !== tags.length) onChange(next);
    setInput('');
  }

  function handleKeyDown(event: KeyboardEvent<HTMLInputElement>) {
    if (event.nativeEvent.isComposing) return;
    if (event.key === 'Enter' || event.key === ',' || event.key === '，') {
      event.preventDefault();
      commit();
    } else if (event.key === 'Backspace' && input === '' && tags.length > 0) {
      onChange(tags.slice(0, -1));
    }
  }

  return (
    <div className="tag-input">
      {tags.map((tag) => (
        <span key={tag} className="tag-chip-app">
          <span>#{tag}</span>
          <button
            type="button"
            onClick={() => onChange(tags.filter((item) => item !== tag))}
            aria-label={t('tags.removeAria', { tag })}
            title={t('tags.remove')}
          >
            <X size={11} />
          </button>
        </span>
      ))}
      <input
        type="text"
        value={input}
        onChange={(event) => {
          const value = event.target.value;
          if (/[,，]/.test(value)) commit(value);
          else setInput(value);
        }}
        onKeyDown={handleKeyDown}
        onBlur={() => commit()}
        placeholder={tags.length ? t('tags.add') : t('tags.addPlaceholder')}
        aria-label={t('tags.add')}
        spellCheck={false}
      />
    </div>
  );
}
