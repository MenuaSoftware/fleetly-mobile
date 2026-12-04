import { StyleSheet, Text, type TextProps } from 'react-native';

import { FontFamily, Fonts, ThemeColor } from '@/constants/theme';
import { useTheme } from '@/hooks/use-theme';

export type ThemedTextProps = TextProps & {
  type?: 'default' | 'title' | 'small' | 'smallBold' | 'subtitle' | 'link' | 'linkPrimary' | 'code' | 'button';
  themeColor?: ThemeColor;
};

/**
 * Text in Archivo (docs/design.md): headings in the wide cut, figures
 * tabular everywhere so kilometres, plates and times line up. `button`
 * is the label on an accent button, in the colour that passes AA on it
 * in both themes.
 */
export function ThemedText({ style, type = 'default', themeColor, ...rest }: ThemedTextProps) {
  const theme = useTheme();
  const color = theme[themeColor ?? (type === 'button' ? 'onAccent' : 'text')];

  return (
    <Text
      style={[
        { color },
        styles.base,
        type === 'default' && styles.default,
        type === 'title' && styles.title,
        type === 'small' && styles.small,
        type === 'smallBold' && styles.smallBold,
        type === 'subtitle' && styles.subtitle,
        type === 'link' && styles.link,
        type === 'linkPrimary' && [styles.link, { color: theme.accent }],
        type === 'code' && styles.code,
        type === 'button' && styles.button,
        style,
      ]}
      {...rest}
    />
  );
}

const styles = StyleSheet.create({
  base: { fontVariant: ['tabular-nums'] },
  default: { fontFamily: FontFamily.regular, fontSize: 16, lineHeight: 23 },
  small: { fontFamily: FontFamily.regular, fontSize: 15, lineHeight: 21 },
  smallBold: { fontFamily: FontFamily.semibold, fontSize: 15, lineHeight: 21 },
  title: { fontFamily: FontFamily.display, fontSize: 32, lineHeight: 38, letterSpacing: -0.4 },
  subtitle: { fontFamily: FontFamily.display, fontSize: 24, lineHeight: 30, letterSpacing: -0.3 },
  link: { fontFamily: FontFamily.medium, fontSize: 15, lineHeight: 21 },
  code: { fontFamily: Fonts.mono, fontSize: 12 },
  button: { fontFamily: FontFamily.medium, fontSize: 17, lineHeight: 22 },
});
