import Box from '@mui/material/Box';
import Stack from '@mui/material/Stack';
import IconButton from '@mui/material/IconButton';
import Typography from '@mui/material/Typography';
import CheckRounded from '@mui/icons-material/CheckRounded';
import { COLORS } from '../lib/constants';

export default function ColorField({
  value,
  onChange,
}: {
  value: string;
  onChange: (value: string) => void;
}) {
  return (
    <Stack
      direction="row"
      alignItems="center"
      spacing={1}
      sx={{
        width: '100%',
        maxWidth: '100%',
        minWidth: 0,
        overflow: 'hidden',
      }}
    >
      <Typography
        variant="body2"
        sx={{
          flexShrink: 0,
          whiteSpace: 'nowrap',
        }}
      >
        رنگ
      </Typography>

      <Box
        role="group"
        aria-label="انتخاب رنگ"
        sx={{
          display: 'flex',
          alignItems: 'center',
          gap: 1,
          minWidth: 0,
          flex: '1 1 0%',
          maxWidth: '100%',
          overflowX: 'auto',
          overflowY: 'hidden',
          py: 1,
          px: 0.5,
          scrollbarWidth: 'thin',
          overscrollBehaviorX: 'contain',
          WebkitOverflowScrolling: 'touch',
          touchAction: 'pan-x',
        }}
      >
        {COLORS.map((color) => (
          <IconButton
            key={color}
            aria-label={`انتخاب رنگ ${color}`}
            aria-pressed={color === value}
            onClick={() => onChange(color)}
            sx={{
              width: 34,
              height: 34,
              minWidth: 34,
              minHeight: 34,
              flex: '0 0 34px',
              bgcolor: color,
              color: 'white',
              border: '2px solid',
              borderColor: color === value
                ? 'text.primary'
                : 'transparent',
              '&:hover': {
                bgcolor: color,
                opacity: 0.85,
              },
              '&:focus-visible': {
                outline: '2px solid',
                outlineColor: 'primary.main',
                outlineOffset: 2,
              },
            }}
          >
            {value === color && (
              <CheckRounded sx={{ fontSize: 18 }} />
            )}
          </IconButton>
        ))}
      </Box>
    </Stack>
  );
}