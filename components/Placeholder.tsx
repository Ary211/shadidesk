import { View } from 'react-native';
import { Card, Screen, Title, Txt } from './ui';

/** Temporary screen for tabs that arrive in a later phase. */
export function Placeholder({ title, phase }: { title: string; phase: number }) {
  return (
    <Screen>
      <View>
        <Title size={32}>{title}</Title>
      </View>
      <Card>
        <Txt>Yeh screen Phase {phase} mein banegi.</Txt>
      </Card>
    </Screen>
  );
}
