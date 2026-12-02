PROGRAM main
  VAR
    ROBOT : KUKA_CONNECT;
    EJES : KUKA_AXIS;
    EN_LINEA AT %QX0.1 : BOOL; (* H1: conectado al KR C4 *)
    FALLA AT %QX0.2 : BOOL;    (* H2: falla de conexión o de lectura *)
    EJES_OK AT %QX0.4 : BOOL;  (* lectura de $AXIS_ACT válida *)
    EN_HOME AT %QX0.5 : BOOL;  (* robot en HOME: A2 = -90, A3 = 90 *)
    A1 : REAL; (* grados *)
    A2 : REAL;
    A3 : REAL;
  END_VAR

  ROBOT(ENABLE := TRUE, IP := '192.168.250.30', PORT := 7000);
  EJES(ENABLE := ROBOT.CONNECTED);

  EN_LINEA := ROBOT.CONNECTED;
  FALLA := ROBOT.ERROR OR EJES.ERROR;
  EJES_OK := EJES.VALID;
  A1 := EJES.A1;
  A2 := EJES.A2;
  A3 := EJES.A3;
  EN_HOME := EJES.VALID AND ABS(EJES.A2 + 90.0) < 0.5 AND ABS(EJES.A3 - 90.0) < 0.5;
END_PROGRAM
