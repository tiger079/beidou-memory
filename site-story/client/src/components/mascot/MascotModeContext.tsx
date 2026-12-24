import React, {
  createContext,
  useCallback,
  useContext,
  useEffect,
  useState,
  type ReactNode,
} from 'react';

const STORAGE_KEY: string = 'beidou-pixel-mode-v2';

interface MascotModeValue {
  pixel: boolean;
  togglePixel: () => void;
}

const MascotModeContext = createContext<MascotModeValue>({
  pixel: true,
  togglePixel: () => {},
});

interface MascotModeProviderProps {
  children: ReactNode;
}

export const MascotModeProvider: React.FC<MascotModeProviderProps> = ({
  children,
}) => {
  const [pixel, setPixel] = useState<boolean>(() => {
    if (typeof window === 'undefined') {
      return true;
    }
    try {
      return window.localStorage.getItem(STORAGE_KEY) !== '0';
    } catch {
      return true;
    }
  });

  useEffect(() => {
    document.documentElement.classList.toggle('pixel-mode', pixel);
    return (): void => {
      document.documentElement.classList.remove('pixel-mode');
    };
  }, [pixel]);

  const togglePixel = useCallback((): void => {
    const next: boolean = !pixel;
    setPixel(next);
    try {
      window.localStorage.setItem(STORAGE_KEY, next ? '1' : '0');
    } catch {
      // localStorage 不可用时仅本次会话生效
    }
  }, [pixel]);

  return (
    <MascotModeContext.Provider value={{ pixel, togglePixel }}>
      {children}
    </MascotModeContext.Provider>
  );
};

export const useMascotMode = (): MascotModeValue =>
  useContext(MascotModeContext);
