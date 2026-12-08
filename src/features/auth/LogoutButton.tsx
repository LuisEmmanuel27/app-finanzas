import { authClient } from '@/lib/auth-client';
import styles from './AuthButton.module.scss';

export default function LogoutButton() {
  const handleClick = async () => {
    await authClient.signOut();
    window.location.href = '/login';
  };

  return (
    <button type="button" className={styles.button} onClick={handleClick}>
      Cerrar sesión
    </button>
  );
}