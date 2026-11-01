import { useRef, type KeyboardEvent, type ReactNode } from 'react';
import type { PanelCategory, PanelCategoryId } from './panelCategories';
import { PanelIcon } from './ControlPrimitives';

interface PanelCategoryNavProps {
  categories: readonly PanelCategory[];
  active: string;
  onChange: (id: PanelCategoryId) => void;
  panelId?: string;
}

export function PanelCategoryNav({
  categories,
  active,
  onChange,
  panelId = 'panel-category-panel',
}: PanelCategoryNavProps) {
  const tabRefs = useRef<Array<HTMLButtonElement | null>>([]);
  const focusTab = (index: number) => {
    const count = categories.length;
    if (count === 0) return;
    const nextIndex = (index + count) % count;
    tabRefs.current[nextIndex]?.focus();
    onChange(categories[nextIndex].id);
  };

  const handleKeyDown = (event: KeyboardEvent<HTMLButtonElement>, index: number) => {
    if (event.key === 'ArrowRight' || event.key === 'ArrowDown') {
      event.preventDefault();
      focusTab(index + 1);
    } else if (event.key === 'ArrowLeft' || event.key === 'ArrowUp') {
      event.preventDefault();
      focusTab(index - 1);
    } else if (event.key === 'Home') {
      event.preventDefault();
      focusTab(0);
    } else if (event.key === 'End') {
      event.preventDefault();
      focusTab(categories.length - 1);
    }
  };

  return (
    <nav
      id={`${panelId}-tablist`}
      className="panel-category-nav"
      role="tablist"
      aria-label="Catégories du panneau"
      aria-orientation="vertical"
    >
      {categories.map((category, index) => (
        <button
          key={category.id}
          type="button"
          className="panel-category-nav__item"
          id={`${panelId}-tab-${category.id}`}
          role="tab"
          aria-selected={active === category.id}
          aria-controls={panelId}
          aria-label={`${category.label}. ${category.hint}`}
          tabIndex={active === category.id ? 0 : -1}
          data-active={active === category.id ? 'true' : 'false'}
          data-category={category.id}
          data-tip={`${category.label} — ${category.hint}`}
          onClick={() => onChange(category.id as PanelCategoryId)}
          onKeyDown={(event) => handleKeyDown(event, index)}
          ref={(element) => {
            tabRefs.current[index] = element;
          }}
        >
          <PanelIcon name={category.icon} size={16} />
          <span className="panel-category-nav__label">{category.label}</span>
        </button>
      ))}
    </nav>
  );
}

interface PanelCategoryBodyProps {
  children: ReactNode;
  active: PanelCategoryId;
  panelId?: string;
}

export function PanelCategoryBody({
  children,
  active,
  panelId = 'panel-category-panel',
}: PanelCategoryBodyProps) {
  return (
    <div
      id={panelId}
      className="panel-category-body"
      role="tabpanel"
      aria-labelledby={`${panelId}-tab-${active}`}
      tabIndex={0}
    >
      {children}
    </div>
  );
}
