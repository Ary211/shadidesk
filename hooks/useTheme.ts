import { useColorScheme } from 'react-native';
import { dark, light, type Colors } from '@/constants/theme';

export function useTheme(): { c: Colors; isDark: boolean } {
  const isDark = useColorScheme() === 'dark';
  return { c: isDark ? dark : light, isDark };
}
