-- Base de données Conventions, cours CM5 (schéma relationnel), script V1.2.0.
-- Auteur : Mickaël Martin-Nevot, licence CC BY-NC-SA.
-- Source : https://www.mickael-martin-nevot.com/univ-amu/iut/but-informatique/introduction-aux-bases-de-donnees-et-sql/s47-cm5-schema-relationnel.sql
-- Repris tel quel ; seul le COMMIT final est ajouté.

-- V1.2.0

PROMPT "Création de la base de données Conventions";

-- **************************************************************************** Définition des données

PROMPT "Définition des données";

DROP TABLE IF EXISTS Organigramme CASCADE CONSTRAINTS PURGE;
DROP TABLE IF EXISTS Convention CASCADE CONSTRAINTS PURGE;
DROP TABLE IF EXISTS Etudiant CASCADE CONSTRAINTS PURGE;
DROP TABLE IF EXISTS Personnel CASCADE CONSTRAINTS PURGE;
DROP TABLE IF EXISTS Societe CASCADE CONSTRAINTS PURGE;

CREATE TABLE Etudiant (
    idE NUMBER(38) NOT NULL,
    nom VARCHAR2(25) NOT NULL,
    prenom VARCHAR2(20),
    email VARCHAR2(25),
    sexe CHAR(1),
    dateN DATE,
    adresse VARCHAR2(60),
    annee NUMBER(1) DEFAULT 3,
    tel CHAR(14),
	CONSTRAINT pk_Etudiant PRIMARY KEY (idE),
	CONSTRAINT uk_Etudiant_01 UNIQUE (email),
    CONSTRAINT uk_Etudiant_02 UNIQUE (nom, prenom),
	CONSTRAINT ch_Etudiant_sexe CHECK (sexe IN ('M', 'F') OR sexe IS NULL),
	CONSTRAINT ch_Etudiant_annee CHECK (annee < 4),
	CONSTRAINT ch_Etudiant_tel CHECK (REGEXP_LIKE(tel, '[0-9][0-9]-[0-9][0-9]-[0-9][0-9]-[0-9][0-9]-[0-9][0-9]'))
);

CREATE TABLE Societe (
    idS NUMBER(38) NOT NULL PRIMARY KEY,
    nom VARCHAR2(25) NOT NULL UNIQUE,
    raisonS VARCHAR2(20),
    activite NUMBER(2),
    adresse VARCHAR2(60)
);

CREATE TABLE Personnel (
    idP NUMBER(38) NOT NULL,
    nom VARCHAR2(25) NOT NULL,
    prenom VARCHAR2(20),
    idS NUMBER(38) NOT NULL,
    salaire NUMBER(8, 2),
	CONSTRAINT pk_Personnel PRIMARY KEY (idP),
    CONSTRAINT fk_Personnel_Societe FOREIGN KEY (idS) REFERENCES Societe(idS)
);

CREATE TABLE Convention (
    idE NUMBER(38) NOT NULL,
    idS NUMBER(38) NOT NULL,
    idP NUMBER(38) NOT NULL,
    dateC DATE,
    date_deb DATE,
    duree NUMBER(38),
    intitule VARCHAR2(50),
    note NUMBER(2),
    CONSTRAINT pk_Convention PRIMARY KEY (idE, idS, idP),
    CONSTRAINT fk_Convention_Etudiant FOREIGN KEY (idE) REFERENCES Etudiant(idE),
    CONSTRAINT fk_Convention_Societe FOREIGN KEY (idS) REFERENCES Societe(idS),
    CONSTRAINT fk_Convention_Personnel FOREIGN KEY (idP) REFERENCES Personnel(idP),
    CONSTRAINT ch_Convention_date CHECK (dateC < date_deb)
);

CREATE TABLE Organigramme (
    employe NUMBER(38) NOT NULL,
	responsable NUMBER(38),
	CONSTRAINT pk_Organigramme PRIMARY KEY (employe),
	CONSTRAINT fk_Organigramme_Organigramme FOREIGN KEY (responsable) REFERENCES Organigramme(employe),
	CONSTRAINT fk_Organigramme_Personnel_01 FOREIGN KEY (employe) REFERENCES Personnel(idP),
	CONSTRAINT fk_Organigramme_Personnel_02 FOREIGN KEY (responsable) REFERENCES Personnel(idP)
);

-- **************************************************************************** Insertions des données

PROMPT "Insertions des données";

PROMPT "Insertions des données de la table Etudiant";

INSERT INTO Etudiant (idE, nom, prenom, email, sexe, dateN, adresse, annee, tel) VALUES (8, 'Dupond', 'Lulu', 'dupond.lulu@jmail.com', 'M', TO_DATE('2001-03-16', 'YYYY-MM-DD'), 'Aix_en_Pce', 3, '01-23-45-67-89');
INSERT INTO Etudiant (idE, nom, prenom, email, sexe, dateN, adresse, annee, tel) VALUES (12, 'Duvent', 'Yves', 'duvent.yves@jmail.com', 'M', TO_DATE('2001-04-20', 'YYYY-MM-DD'), 'Marseille', 2, '01-23-45-67-89');
INSERT INTO Etudiant (idE, nom, prenom, email, sexe, dateN, adresse, annee, tel) VALUES (14, 'Dupond', 'Maurice', 'dupond.maurice@jmail.com', 'M', TO_DATE('2002-04-17', 'YYYY-MM-DD'), 'Marseille', 3, '01-23-45-67-89');
INSERT INTO Etudiant (idE, nom, prenom, email, sexe, dateN, adresse, annee, tel) VALUES (15, 'Durand', 'Helene', 'durand.helene@jmail.com', 'F', TO_DATE('2002-04-18', 'YYYY-MM-DD'), 'Gardanne', 1, '01-23-45-67-89');
INSERT INTO Etudiant (idE, nom, prenom, email, sexe, dateN, adresse, annee, tel) VALUES (17, 'Tapioca', 'Lulu', 'tapioca.lulu@jmail.com', 'M', TO_DATE('2000-05-11', 'YYYY-MM-DD'), NULL, 3, '01-23-45-67-89');
INSERT INTO Etudiant (idE, nom, prenom, email, sexe, dateN, adresse, annee, tel) VALUES (45, 'Deschamps', 'Jean', 'deschamps.jean@jmail.com', 'M', TO_DATE('2002-04-20', 'YYYY-MM-DD'), 'Aix_en_Pce', 2, '01-23-45-67-89');

PROMPT "Insertions des données de la table Societe";

INSERT INTO Societe (idS, nom, raisonS, activite, adresse) VALUES (8, 'Microware', 'SARL', 8 ,'Aix_en_Pce');
INSERT INTO Societe (idS, nom, raisonS, activite, adresse) VALUES (13, 'EdF', 'SEM', 15, 'Marseille');
INSERT INTO Societe (idS, nom, raisonS, activite, adresse) VALUES (21, 'TOTAL', 'SA', 9, 'Fos_sur_Mer');
INSERT INTO Societe (idS, nom, raisonS, activite, adresse) VALUES (34, 'Almacom', 'SARL', 7, 'Aubagne');

PROMPT "Insertions des données de la table Personnel";

INSERT INTO Personnel (idP, nom, prenom, idS, salaire) VALUES (2, 'Durand', 'Jules', 8, 3100);
INSERT INTO Personnel (idP, nom, prenom, idS, salaire) VALUES (4, 'Dupond', 'Emile', 8, 2420);
INSERT INTO Personnel (idP, nom, prenom, idS, salaire) VALUES (7, 'Toulemonde', 'Rene', 8, 1960);
INSERT INTO Personnel (idP, nom, prenom, idS, salaire) VALUES (12, 'Mirabeau', 'Regine', 13, 1810.5);
INSERT INTO Personnel (idP, nom, prenom, idS, salaire) VALUES (19, 'Petitjean', 'Helene', 21, 1750);
INSERT INTO Personnel (idP, nom, prenom, idS, salaire) VALUES (53, 'Duvent', 'Yves', 34, 3200);
INSERT INTO Personnel (idP, nom, prenom, idS, salaire) VALUES (61, 'Martin', 'Louis', 21, 2670);
INSERT INTO Personnel (idP, nom, prenom, idS, salaire) VALUES (69, 'Dubois', 'Thomas', 8, 2200);

PROMPT "Insertions des données de la table Convention";

INSERT INTO Convention (idE, idS, idP, dateC, date_deb, duree, intitule, note) VALUES (8, 8, 2, TO_DATE('2020-06-10', 'YYYY-MM-DD'), NULL, 3, 'conception d''un logiciel …', 16);
INSERT INTO Convention (idE, idS, idP, dateC, date_deb, duree, intitule, note) VALUES (17, 8, 7, TO_DATE('2020-05-8', 'YYYY-MM-DD'), NULL, 4, '… realisation d''un serveur WEB', 14);
INSERT INTO Convention (idE, idS, idP, dateC, date_deb, duree, intitule, note) VALUES (15, 13, 12, TO_DATE('2020-04-12', 'YYYY-MM-DD'), TO_DATE('2020-7-01', 'YYYY-MM-DD'), 5, '… logiciel de controle / commande', 11);
INSERT INTO Convention (idE, idS, idP, dateC, date_deb, duree, intitule, note) VALUES (17, 34, 53, TO_DATE('2021-03-2', 'YYYY-MM-DD'), NULL, 6, 'logiciel de transfert de fichiers', 14);
INSERT INTO Convention (idE, idS, idP, dateC, date_deb, duree, intitule, note) VALUES (8, 34, 53, TO_DATE('2021-03-2', 'YYYY-MM-DD'), TO_DATE('2021-5-15', 'YYYY-MM-DD'), 6, 'prototype de modem externe', 18);
INSERT INTO Convention (idE, idS, idP, dateC, date_deb, duree, intitule, note) VALUES (12, 13, 12, TO_DATE('2020-06-2', 'YYYY-MM-DD'), NULL, 6, '… carte d''acquisition', 13);
INSERT INTO Convention (idE, idS, idP, dateC, date_deb, duree, intitule, note) VALUES (8, 21, 19, TO_DATE('2020-05-21', 'YYYY-MM-DD'), NULL, 5, 'logiciel de traitement d''images', 17);
INSERT INTO Convention (idE, idS, idP, dateC, date_deb, duree, intitule, note) VALUES (15, 8, 4, TO_DATE('2021-06-6', 'YYYY-MM-DD'), NULL, 6, '… driver de carte vidEo', 10);

PROMPT "Insertions des données de la table Organigramme";

INSERT INTO Organigramme (employe, responsable) VALUES (2, NULL);
INSERT INTO Organigramme (employe, responsable) VALUES (12, NULL);
INSERT INTO Organigramme (employe, responsable) VALUES (53, NULL);
INSERT INTO Organigramme (employe, responsable) VALUES (61, NULL);
INSERT INTO Organigramme (employe, responsable) VALUES (19, 61);
INSERT INTO Organigramme (employe, responsable) VALUES (4, 2);
INSERT INTO Organigramme (employe, responsable) VALUES (7, 4);
INSERT INTO Organigramme (employe, responsable) VALUES (69, 2);

PROMPT "Fin de la création de la base de données Conventions";

COMMIT;
