import { Stack } from "expo-router";

export default function RootLayout() {
  return (
    <Stack>
      <Stack.Screen
        name="index"
        options={{
          title: 'Sleep Tracker', // This sets the header title
          headerStyle: { backgroundColor: '#22223b' },
          headerTintColor: '#fff',
        }}
      />
    </Stack>
  );
}
