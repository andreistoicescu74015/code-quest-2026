import { StyleSheet, Text, TextInput, View } from 'react-native';

import { Radius, Spacing, TOUCH_TARGET, Type, useTheme } from '@/theme';

type Props = {
  label: string;
  value: string;
  onChangeText: (text: string) => void;
  /** A hint under the field. An error replaces it. */
  help?: string;
  error?: string;
  secret?: boolean;
  /** Names of accounts and passwords are typed as they are, without corrections. */
  plain?: boolean;
  onSubmit?: () => void;
};

export function TextField({ label, value, onChangeText, help, error, secret = false, plain = false, onSubmit }: Props) {
  const theme = useTheme();
  return (
    <View style={styles.field}>
      <Text style={[Type.label, { color: theme.textSecondary }]}>{label}</Text>
      <TextInput
        accessibilityLabel={label}
        autoCapitalize={plain || secret ? 'none' : 'sentences'}
        autoCorrect={!(plain || secret)}
        onChangeText={onChangeText}
        onSubmitEditing={onSubmit}
        placeholderTextColor={theme.textSecondary}
        secureTextEntry={secret}
        style={[
          Type.body,
          styles.input,
          { color: theme.text, backgroundColor: theme.surface, borderColor: error ? theme.error : theme.outline },
        ]}
        value={value}
      />
      {(error ?? help) !== undefined && <Text style={[Type.small, { color: error ? theme.error : theme.textSecondary }]}>{error ?? help}</Text>}
    </View>
  );
}

const styles = StyleSheet.create({
  field: { gap: Spacing.one },
  input: { minHeight: TOUCH_TARGET, borderWidth: 1, borderRadius: Radius.control, paddingHorizontal: Spacing.four },
});
