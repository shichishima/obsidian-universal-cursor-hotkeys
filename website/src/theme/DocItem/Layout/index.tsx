/**
 * Swizzled from @docusaurus/theme-classic's DocItem/Layout (index.tsx).
 *
 * The only change from the original: the ModeTabs segmented control renders
 * ABOVE DocBreadcrumbs instead of the markdown content's own top-of-page
 * slot, on two kinds of docs:
 *   - The plugin's 12 mode-specific docs (identified by a `mode`
 *     frontmatter field — see docs/for-everyone/, docs/vim-mode/,
 *     docs/macos-emacs-style/): tabs render with that mode active.
 *   - Cross-mode docs opting in via `show_mode_tabs: true` frontmatter
 *     (Behavior Options, Changelog): tabs render with none active — same
 *     `current={undefined}` treatment ModeTabs already uses on the Overview
 *     page, just sticky here instead of inline in the page body.
 * Coarse-grained (which of the 3 modes, or "none of them") belongs above
 * fine-grained (breadcrumb trail within that page), not below it. The
 * Overview page (no `mode`, no `show_mode_tabs`) is unaffected — it places
 * its own non-sticky ModeTabs inline in docs/index.md instead.
 *
 * Second change: the sidebar-order prev/next paginator is replaced by
 * OtherPages, which links to the other pages of the same mode. These docs
 * have no reading order, and the paginator chained the modes together.
 */

import React, {type ReactNode} from 'react';
import clsx from 'clsx';
import {useWindowSize} from '@docusaurus/theme-common';
import {useDoc} from '@docusaurus/plugin-content-docs/client';
import DocVersionBanner from '@theme/DocVersionBanner';
import DocVersionBadge from '@theme/DocVersionBadge';
import DocItemFooter from '@theme/DocItem/Footer';
import DocItemTOCMobile from '@theme/DocItem/TOC/Mobile';
import DocItemTOCDesktop from '@theme/DocItem/TOC/Desktop';
import DocItemContent from '@theme/DocItem/Content';
import DocBreadcrumbs from '@theme/DocBreadcrumbs';
import ContentVisibility from '@theme/ContentVisibility';
import type {Props} from '@theme/DocItem/Layout';

import ModeTabs, {type Mode} from '@site/src/components/ModeTabs';
import OtherPages from '@site/src/components/OtherPages';

import styles from './styles.module.css';

/**
 * Decide if the toc should be rendered, on mobile or desktop viewports
 */
function useDocTOC() {
  const {frontMatter, toc} = useDoc();
  const windowSize = useWindowSize();

  const hidden = frontMatter.hide_table_of_contents;
  const canRender = !hidden && toc.length > 0;

  const mobile = canRender ? <DocItemTOCMobile /> : undefined;

  const desktop =
    canRender && (windowSize === 'desktop' || windowSize === 'ssr') ? (
      <DocItemTOCDesktop />
    ) : undefined;

  return {
    hidden,
    mobile,
    desktop,
  };
}

const MODES: readonly Mode[] = ['for-everyone', 'vim-mode', 'macos-emacs-style'];

export default function DocItemLayout({children}: Props): ReactNode {
  const docTOC = useDocTOC();
  const {metadata, frontMatter} = useDoc();
  // `mode` is also reused as a looser grouping key by OtherPages (e.g.
  // `for-developers/hotkey-preset-assistant`), so only the 3 real modes
  // should trigger this tab bar.
  const rawMode = (frontMatter as {mode?: string}).mode;
  const mode = MODES.includes(rawMode as Mode) ? (rawMode as Mode) : undefined;
  const showModeTabs =
    Boolean(mode) || (frontMatter as {show_mode_tabs?: boolean}).show_mode_tabs === true;
  return (
    <div className="row">
      <div className={clsx('col', !docTOC.hidden && styles.docItemCol)}>
        <ContentVisibility metadata={metadata} />
        <DocVersionBanner />
        <div className={styles.docItemContainer}>
          <article className={clsx(showModeTabs && styles.articlePullUp)}>
            {showModeTabs && <ModeTabs current={mode} />}
            <DocBreadcrumbs />
            <DocVersionBadge />
            {docTOC.mobile}
            <DocItemContent>{children}</DocItemContent>
            <DocItemFooter />
          </article>
          <OtherPages />
        </div>
      </div>
      {docTOC.desktop && <div className="col col--3">{docTOC.desktop}</div>}
    </div>
  );
}
