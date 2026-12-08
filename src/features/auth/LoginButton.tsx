import { authClient } from "@/lib/auth-client";
import { useState } from "react";
import styles from './AuthButton.module.scss';

export default function LoginButton(){
  const [loading, setLoading] = useState(false)

  const handleClick = async () => {
    setLoading(true)

    // Redirige a Google; al volver, Better Auth crea la sesión
    await authClient.signIn.social({
      provider: 'google',
      callbackURL: '/',
      errorCallbackURL: '/login?error=1',
    })
  }

    return (
    <button type="button" className={styles.button} onClick={handleClick} disabled={loading}>
      {loading ? 'Abriendo Google...' : 'Entrar con Google'}
    </button>
  )
}