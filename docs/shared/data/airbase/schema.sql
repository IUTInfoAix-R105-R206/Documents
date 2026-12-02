-- Airbase - Schéma adapté pour PostgreSQL/SQLite
-- Base de données de gestion simplifiée d'une compagnie aérienne

DROP TABLE IF EXISTS Vol;
DROP TABLE IF EXISTS Avion;
DROP TABLE IF EXISTS Pilote;

CREATE TABLE Pilote (
    numPil      INTEGER,
    nomPil      VARCHAR(25) NOT NULL,
    adresse     VARCHAR(20) NOT NULL,
    salaire     NUMERIC(8,2) NOT NULL,
    CONSTRAINT pk_Pilote PRIMARY KEY (numPil)
);

CREATE TABLE Avion (
    numAv       INTEGER,
    nomAv       VARCHAR(20) NOT NULL,
    capacite    INTEGER NOT NULL,
    localisation VARCHAR(20) NOT NULL,
    CONSTRAINT pk_Avion PRIMARY KEY (numAv)
);

CREATE TABLE Vol (
    numVol      INTEGER,
    numPil      INTEGER NOT NULL,
    numAv       INTEGER NOT NULL,
    villeDep    VARCHAR(20) NOT NULL,
    villeArr    VARCHAR(20) NOT NULL,
    heureDep    TIME NOT NULL,
    heureArr    TIME NOT NULL,
    CONSTRAINT pk_Vol PRIMARY KEY (numVol),
    CONSTRAINT fk_Vol_Pilote FOREIGN KEY (numPil) REFERENCES Pilote(numPil),
    CONSTRAINT fk_Vol_Avion  FOREIGN KEY (numAv)  REFERENCES Avion(numAv)
);
