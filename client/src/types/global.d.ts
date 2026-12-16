declare module '*.css';

interface ImportMeta {
  glob: (
    pattern: string,
    options?: { eager?: boolean },
  ) => Record<string, unknown>;
}

/** 构建期形态标记：托管 false / 自部署 true（由两套 vite 配置的 define 注入） */
declare const __SELFHOST__: boolean;

// Type declarations for importing static assets
declare module '*.png' {
  const value: string;
  export default value;
}

declare module '*.jpg' {
  const value: string;
  export default value;
}

declare module '*.jpeg' {
  const value: string;
  export default value;
}

declare module '*.gif' {
  const value: string;
  export default value;
}

declare module '*.webp' {
  const value: string;
  export default value;
}

declare module '*.ico' {
  const value: string;
  export default value;
}

declare module '*.json' {
  const value: any;
  export default value;
}

declare module '*.md' {
  const value: string;
  export default value;
}

declare module '*?raw' {
  const content: string;
  export default content;
}

declare module '*.csv' {
  const value: string;
  export default value;
}

declare namespace React {
  export interface CSSProperties {
    [key: `--${string}`]: string | number | undefined;
  }
}
