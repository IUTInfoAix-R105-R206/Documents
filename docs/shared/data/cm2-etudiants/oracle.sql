-- Base de données exemple du cours CM2 (algèbre relationnelle), V1.7.1, page 3.
-- Auteurs : Mickaël Martin-Nevot et Christian Ernst, licence CC BY-NC-SA.
-- Valeurs du cours ; types et clés repris du script du CM5.

DROP TABLE IF EXISTS Stagiaire CASCADE CONSTRAINTS PURGE;
DROP TABLE IF EXISTS Convention CASCADE CONSTRAINTS PURGE;
DROP TABLE IF EXISTS Personnel CASCADE CONSTRAINTS PURGE;
DROP TABLE IF EXISTS Societe CASCADE CONSTRAINTS PURGE;
DROP TABLE IF EXISTS Etudiant CASCADE CONSTRAINTS PURGE;

CREATE TABLE Etudiant (
    idE NUMBER(38) NOT NULL,
    nom VARCHAR2(25) NOT NULL,
    prenom VARCHAR2(20),
    sexe CHAR(1),
    dateN DATE,
    adresse VARCHAR2(60),
    annee NUMBER(1),
    CONSTRAINT pk_Etudiant PRIMARY KEY (idE)
);

CREATE TABLE Societe (
    idS NUMBER(38) NOT NULL,
    nom VARCHAR2(25) NOT NULL,
    raisonS VARCHAR2(20),
    activite NUMBER(2),
    adresse VARCHAR2(60),
    CONSTRAINT pk_Societe PRIMARY KEY (idS)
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
    duree NUMBER(38),
    intitule VARCHAR2(50),
    note NUMBER(2),
    CONSTRAINT pk_Convention PRIMARY KEY (idE, idS, idP),
    CONSTRAINT fk_Convention_Etudiant FOREIGN KEY (idE) REFERENCES Etudiant(idE),
    CONSTRAINT fk_Convention_Societe FOREIGN KEY (idS) REFERENCES Societe(idS),
    CONSTRAINT fk_Convention_Personnel FOREIGN KEY (idP) REFERENCES Personnel(idP)
);

CREATE TABLE Stagiaire (
    idSt NUMBER(38) NOT NULL,
    nom VARCHAR2(25) NOT NULL,
    prenom VARCHAR2(20),
    sexe CHAR(1),
    dateN DATE,
    adresse VARCHAR2(60),
    annee NUMBER(1),
    CONSTRAINT pk_Stagiaire PRIMARY KEY (idSt)
);

INSERT INTO Etudiant (idE, nom, prenom, sexe, dateN, adresse, annee) VALUES (8, 'Dupond', 'Lulu', 'M', TO_DATE('1981-03-16', 'YYYY-MM-DD'), 'Aix_en_Pce', 3);
INSERT INTO Etudiant (idE, nom, prenom, sexe, dateN, adresse, annee) VALUES (12, 'Duvent', 'Yves', 'M', TO_DATE('1981-04-20', 'YYYY-MM-DD'), 'Marseille', 2);
INSERT INTO Etudiant (idE, nom, prenom, sexe, dateN, adresse, annee) VALUES (14, 'Dupond', 'Maurice', 'M', TO_DATE('1982-04-17', 'YYYY-MM-DD'), 'Marseille', 3);
INSERT INTO Etudiant (idE, nom, prenom, sexe, dateN, adresse, annee) VALUES (15, 'Durand', 'Helene', 'F', TO_DATE('1982-04-18', 'YYYY-MM-DD'), 'Gardanne', 1);
INSERT INTO Etudiant (idE, nom, prenom, sexe, dateN, adresse, annee) VALUES (17, 'Tapioca', 'Lulu', 'M', TO_DATE('1980-05-11', 'YYYY-MM-DD'), NULL, 3);
INSERT INTO Etudiant (idE, nom, prenom, sexe, dateN, adresse, annee) VALUES (45, 'Deschamps', 'Jean', 'M', TO_DATE('1982-04-20', 'YYYY-MM-DD'), 'Aix_en_Pce', 2);

INSERT INTO Societe (idS, nom, raisonS, activite, adresse) VALUES (8, 'Microware', 'SARL', 8, 'Aix_en_Pce');
INSERT INTO Societe (idS, nom, raisonS, activite, adresse) VALUES (13, 'EdF', 'SEM', 15, 'Marseille');
INSERT INTO Societe (idS, nom, raisonS, activite, adresse) VALUES (21, 'TOTAL', 'SA', 9, 'Fos_sur_Mer');
INSERT INTO Societe (idS, nom, raisonS, activite, adresse) VALUES (34, 'Almacom', 'SARL', 7, 'Aubagne');

INSERT INTO Personnel (idP, nom, prenom, idS, salaire) VALUES (2, 'Durand', 'Jules', 8, 3100);
INSERT INTO Personnel (idP, nom, prenom, idS, salaire) VALUES (4, 'Dupond', 'Emile', 8, 2420);
INSERT INTO Personnel (idP, nom, prenom, idS, salaire) VALUES (7, 'Toulemonde', 'Rene', 8, 1960);
INSERT INTO Personnel (idP, nom, prenom, idS, salaire) VALUES (12, 'Mirabeau', 'Regine', 13, 1810.5);
INSERT INTO Personnel (idP, nom, prenom, idS, salaire) VALUES (19, 'Petitjean', 'Helene', 21, 1750);
INSERT INTO Personnel (idP, nom, prenom, idS, salaire) VALUES (53, 'Duvent', 'Yves', 34, 3200);
INSERT INTO Personnel (idP, nom, prenom, idS, salaire) VALUES (61, 'Martin', 'Louis', 21, 2670);

INSERT INTO Convention (idE, idS, idP, dateC, duree, intitule, note) VALUES (8, 8, 2, TO_DATE('2003-06-10', 'YYYY-MM-DD'), 3, 'conception d''un logiciel …', 16);
INSERT INTO Convention (idE, idS, idP, dateC, duree, intitule, note) VALUES (17, 8, 7, TO_DATE('2003-05-08', 'YYYY-MM-DD'), 4, '… realisation d''un serveur WEB', 14);
INSERT INTO Convention (idE, idS, idP, dateC, duree, intitule, note) VALUES (15, 13, 12, TO_DATE('2003-04-12', 'YYYY-MM-DD'), 5, '… logiciel de controle / commande', 11);
INSERT INTO Convention (idE, idS, idP, dateC, duree, intitule, note) VALUES (8, 34, 53, TO_DATE('2004-03-02', 'YYYY-MM-DD'), 6, 'logiciel de transfert de fichiers', 14);
INSERT INTO Convention (idE, idS, idP, dateC, duree, intitule, note) VALUES (17, 34, 53, TO_DATE('2004-03-02', 'YYYY-MM-DD'), 6, 'prototype de modem externe', 18);
INSERT INTO Convention (idE, idS, idP, dateC, duree, intitule, note) VALUES (12, 13, 12, TO_DATE('2003-06-02', 'YYYY-MM-DD'), 6, '… carte d''acquisition', 13);
INSERT INTO Convention (idE, idS, idP, dateC, duree, intitule, note) VALUES (14, 21, 19, TO_DATE('2003-05-21', 'YYYY-MM-DD'), 5, 'logiciel de traitement d''images', 17);
INSERT INTO Convention (idE, idS, idP, dateC, duree, intitule, note) VALUES (15, 8, 4, TO_DATE('2004-06-06', 'YYYY-MM-DD'), 6, '… driver de carte video', 10);

INSERT INTO Stagiaire (idSt, nom, prenom, sexe, dateN, adresse, annee) VALUES (8, 'Dupond', 'Lulu', 'M', TO_DATE('1981-03-16', 'YYYY-MM-DD'), 'Aix_en_Pce', 3);
INSERT INTO Stagiaire (idSt, nom, prenom, sexe, dateN, adresse, annee) VALUES (14, 'Dupond', 'Maurice', 'M', TO_DATE('1982-04-17', 'YYYY-MM-DD'), 'Marseille', 3);
INSERT INTO Stagiaire (idSt, nom, prenom, sexe, dateN, adresse, annee) VALUES (17, 'Tapioca', 'Lulu', 'M', TO_DATE('1980-05-11', 'YYYY-MM-DD'), NULL, 3);
INSERT INTO Stagiaire (idSt, nom, prenom, sexe, dateN, adresse, annee) VALUES (62, 'Balmon', 'Nadia', 'F', TO_DATE('1983-11-21', 'YYYY-MM-DD'), 'Gardanne', 4);

COMMIT;
