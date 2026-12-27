import { Typography } from '@heroui/react/typography';

import { ButtonLink } from '../ui/Button';
import { Link } from 'react-router';
import { useLanguage } from '../lib/language';
import styles from './public.module.css';

export default function NotFound() {
  const t = useLanguage();
  return (
    <div className={['flex items-center justify-center', styles.state].filter(Boolean).join(' ')}>
      <div className="flex flex-col" style={{ gap: '1rem', alignItems: 'center' }}>
        <Typography.Heading level={1}>
          {t({ en: 'Page not found', zh: '页面不存在' })}
        </Typography.Heading>
        <ButtonLink as={Link} to="/" variant="tertiary" size="sm">
          {t({ en: 'Back to Socrates', zh: '返回 Socrates' })}
        </ButtonLink>
      </div>
    </div>
  );
}
