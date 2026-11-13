#!/usr/bin/env python3
"""Koala Manager, fase 0: dodici tavole FigCraft native nello stile delle 12 tavole approvate il 09/11."""
from __future__ import annotations
import json, sys, time
from pathlib import Path
from canvas import Drawing
from figcraft_mcp import FigcraftMcp

HERE = Path(__file__).resolve().parent
OUT = HERE.parent
T = {'bg':'#FBFAF7','side':'#F1F3ED','paper':'#FFFFFF','ink':'#25332B',
     'muted':'#58655D','line':'#DCE2D7','green':'#285B46','soft':'#E3EBDD',
     'amber':'#76571D','warm':'#F5EEDC','red':'#8E4436'}
FOOT = 'Dati e persone illustrativi. Controlli statici.'
AGENTS = [('K','Koala Manager','Manager AI',T['green'],'#FFFFFF'),
          ('P','Paolo','Commerciale','#EAE5F1','#66517E'),
          ('E','Elena','Amministrazione','#E7EDF4','#4B637A'),
          ('M','Marco','Magazzino','#F1EADC','#786246'),
          ('M','Marta','Legale','#ECE6E0','#67534B')]
PERSONAS = {
 'giulia': ('Giulia, titolare', [('team','Direzione'),('chat','Piano organizzativo'),('chat','Deleghe dei reparti')]),
 'luca': ('Luca, Commerciale', [('team','Offerta Cliente Alfa'),('chat','Preventivo Cliente Alfa'),('chat','Follow-up Cliente Alfa')]),
 'sara': ('Sara, capo Commerciale', [('team','Offerta Cliente Alfa'),('chat','Revisione offerte'),('chat','Procedura sconti')]),
}
NAV = [('Chat','chat'),('Stanze','team'),('Agenti','agent'),('Documenti','doc'),('Prove','prove'),('Tracce','trace'),('Azienda','panel')]

class UI(Drawing):
    def txt(self,p,text,x,y,w=None,size=14,bold=False,color=None,lh=None,align='left'):
        return self.text(p,text[:90],text,x,y,w,size,color,bold,lh or round(size*1.45),align)
    def card(self,p,x,y,w,h,fill=None,name='Riquadro',radius=12,stroke=True):
        return self.frame(name,x,y,w,h,p,fill=fill or T['paper'],stroke=T['line'] if stroke else None,radius=radius)
    def tag(self,p,text,x,y,w=None,kind='green'):
        w=w or max(64,round(len(text)*7.2)+20)
        fill,ink=(T['warm'],T['amber']) if kind=='amber' else (T['soft'],T['green'])
        f=self.frame('Stato: '+text,x,y,w,26,p,fill=fill,radius=6)
        self.txt(f,text,0,4,w,12,True,ink,18,'center')
        return f
    def label(self,p,text,x,y,w=332):
        self.txt(p,text.upper(),x,y,w,12,True,T['muted'],18)
    def field(self,p,label,value,y,w=332,x=20):
        self.label(p,label,x,y,w); self.txt(p,value,x,y+25,w,14,lh=21)
    def notice(self,p,text,x,y,w,h=68,amber=False):
        f=self.frame('Avviso: '+text[:55],x,y,w,h,p,fill=T['warm'] if amber else T['soft'],radius=9)
        self.txt(f,text,16,13,w-32,13,color=T['amber'] if amber else T['green'],lh=21)
        return f
    def inspector(self,b,title,subtitle):
        p=self.frame('Pannello: '+title,1040,100,372,810,b,fill=T['side'],stroke=T['line'],radius=12)
        self.txt(p,title,20,20,332,19,True,lh=27)
        self.txt(p,subtitle,20,56,332,12,color=T['muted'],lh=19)
        self.line(p,20,92,332)
        return p
    def input(self,p,label,value,x,y,w,placeholder=False,disabled=False,icon=None):
        if label: self.txt(p,label,x,y,w,13,True,lh=18)
        yy=y+24 if label else y
        f=self.frame('Campo: '+(label or value),x,yy,w,42,p,fill=T['bg'] if disabled else T['paper'],stroke=T['line'],radius=8)
        self.txt(f,value,14,11,w-52,14,color=T['muted'] if (placeholder or disabled) else None,lh=20)
        if icon: self.icon(f,icon,w-32,13,T['muted'],16)
        return f
    def radio(self,p,text,x,y,on=False):
        self.node('ellipse','Scelta',x,y+2,16,16,p,fill=T['paper'],stroke=T['green'] if on else T['muted'],strokeWeight=1.5,strokeAlign='inside')
        if on: self.circle(p,'Scelta attiva',x+4,y+6,8,T['green'])
        self.txt(p,text,x+28,y,290,14,on,lh=20)
    def person(self,p,x,y,initial,size=28,fill='#E4E7DF',ink='#485B4C'):
        a=self.frame('Avatar '+initial,x,y,size,size,p,fill=fill,radius=size/2)
        self.txt(a,initial,0,(size-18)/2,size,12,True,ink,18,'center')
        return a
    def agent(self,p,x,y,name,size=28):
        rec=[a for a in AGENTS if a[1]==name][0]
        return self.person(p,x,y,rec[0],size,rec[3],rec[4])
    def chip(self,p,x,y,w,name,sub,icon='doc'):
        f=self.card(p,x,y,w,46,radius=8,name='Allegato: '+name)
        self.icon(f,icon,13,14,T['green'],17)
        self.txt(f,name,40,5,w-52,13,True,lh=18)
        self.txt(f,sub,40,23,w-52,12,color=T['muted'],lh=18)
        return f
    def table(self,p,x,y,cols,rows,rowh=40,selected=None,bold_first=True):
        xx=x
        for label,w in cols:
            self.txt(p,label.upper(),xx,y,w-12,12,True,T['muted'],18); xx+=w
        total=sum(w for _,w in cols)
        self.line(p,x,y+26,total)
        for i,row in enumerate(rows):
            yy=y+27+i*rowh
            if selected==i: self.rect(p,'Riga selezionata',x-12,yy,total+24,rowh,T['soft'],8)
            xx=x
            for j,(cell,(_,w)) in enumerate(zip(row,cols)):
                if isinstance(cell,tuple):
                    self.tag(p,cell[0],xx,yy+(rowh-26)/2,kind=cell[1])
                else:
                    self.txt(p,cell,xx,yy+(rowh-20)/2,w-12,13 if j else 14,bold_first and j==0,None if j<2 else T['muted'],20)
                xx+=w
            if selected not in (i,i+1): self.line(p,x,yy+rowh,total)
        return y+27+len(rows)*rowh

def sidebar(d,b,nav,persona):
    account,recents=PERSONAS[persona]
    s=d.frame('Navigazione',0,0,260,960,b,fill=T['side'])
    d.koala(s,20,22,32);d.txt(s,'koala',62,17,size=23,bold=True,lh=31)
    d.txt(s,'manager',63,49,size=12,color=T['muted'],lh=18)
    d.button(s,'Nuova chat',16,86,228,nav=='Chat',icon='plus',h=40)
    for i,(label,icon) in enumerate(NAV):
        yy=144+i*38
        if label==nav:d.frame('Sezione selezionata',12,yy-6,236,34,s,fill=T['soft'],radius=7)
        d.icon(s,icon,24,yy+1,T['green'] if label==nav else T['muted'],17)
        d.txt(s,label,52,yy,180,14,label==nav,T['green'] if label==nav else None,21)
    d.line(s,20,414,220);d.txt(s,'LA TUA SQUADRA VIRTUALE',20,428,220,12,True,T['muted'],18)
    for i,(initial,name,role,fill,ink) in enumerate(AGENTS):
        yy=462+i*40
        d.person(s,20,yy,initial,28,fill,ink)
        d.txt(s,name,60,yy-3,174,13,name=='Koala Manager',lh=18)
        d.txt(s,role,60,yy+14,174,12,color=T['muted'],lh=16)
    d.line(s,20,672,220);d.txt(s,'STANZE E CHAT RECENTI',20,686,220,12,True,T['muted'],18)
    for i,(icon,label) in enumerate(recents):
        yy=720+i*32
        active=(nav=='Chat' and persona=='luca' and i==1) or (nav=='Stanze' and i==0)
        if active:d.frame('Voce selezionata',12,yy-5,236,29,s,fill=T['soft'],radius=6)
        d.icon(s,icon,22,yy+2,T['green'] if active else T['muted'],14)
        d.txt(s,label,46,yy,194,12,active,T['green'] if active else T['muted'],19)
    d.line(s,16,842,228)
    d.txt(s,'Studio Rovere',20,859,190,14,True,lh=21);d.icon(s,'down',222,862,T['muted'],16)
    d.txt(s,account,20,886,224,12,color=T['muted'],lh=18)
    d.txt(s,'Account e impostazioni',20,920,224,12,color=T['muted'],lh=18)

def board(d,index,name):
    return d.frame(name,(index%4)*1560,(index//4)*1080,1440,960,fill=T['bg'],clip=True)

def shell(d,index,name,code,nav,title,persona,subtitle=None):
    b=board(d,index,name)
    sidebar(d,b,nav,persona)
    d.txt(b,'Studio Rovere  /  '+nav,292,26,700,13,color=T['muted'],lh=20)
    d.txt(b,'Area di lavoro aziendale',1110,26,302,12,color=T['muted'],lh=20,align='right')
    d.line(b,260,76,1180)
    d.txt(b,title,292,103,720,28,True,lh=39)
    if subtitle:d.txt(b,subtitle,292,155,720,14,color=T['muted'])
    d.txt(b,FOOT,292,930,730,12,color=T['muted'],lh=18)
    d.txt(b,code,1325,930,87,12,color=T['muted'],lh=18,align='right')
    return b

def brand(d,b,code):
    d.koala(b,40,32,32);d.txt(b,'koala',82,27,size=23,bold=True,lh=31)
    d.txt(b,'manager',83,59,size=12,color=T['muted'],lh=18)
    d.txt(b,FOOT,40,930,730,12,color=T['muted'],lh=18)
    d.txt(b,code,1313,930,87,12,color=T['muted'],lh=18,align='right')

def accesso(d,i):
    b=board(d,i,'F0-01 Accesso');brand(d,b,'F0-01')
    c=d.card(b,500,220,440,474,name='Entra')
    d.txt(c,'Entra in Koala Manager',32,32,376,22,True,lh=31)
    d.txt(c,'Usa l’email con cui sei stato invitato.',32,68,376,13,color=T['muted'],lh=20)
    d.input(c,'Email','luca.riva@studiorovere.example',32,112,376)
    d.input(c,'Password','••••••••••••',32,196,376)
    d.txt(c,'Password dimenticata?',32,280,376,13,color=T['green'],lh=20)
    d.button(c,'Entra',32,322,376,True,h=44)
    d.line(c,32,394,376)
    d.txt(c,'Hai ricevuto un invito? Apri il collegamento che trovi\nnell’email e scegli la tua password.',32,410,376,13,color=T['muted'],lh=21)
    return b

def invito(d,i):
    b=board(d,i,'F0-01b Accesso, invito');brand(d,b,'F0-01b')
    c=d.card(b,500,150,440,618,name='Accetta invito')
    d.txt(c,'Entra in Studio Rovere',32,32,376,22,True,lh=31)
    d.txt(c,'Giulia Rovere ti ha invitato a lavorare con il team.',32,68,376,13,color=T['muted'],lh=20)
    n=d.frame('Riepilogo invito',32,108,376,98,c,fill=T['soft'],radius=9)
    for k,(lab,val) in enumerate([('Azienda','Studio Rovere'),('Reparto','Commerciale'),('Ruolo','Collaboratore')]):
        d.txt(n,lab,16,13+k*25,90,13,color=T['green'],lh=20);d.txt(n,val,112,13+k*25,250,13,True,T['green'],20)
    d.input(c,'Email','chiara.sala@studiorovere.example',32,230,376,disabled=True)
    d.input(c,'Nome e cognome','Chiara Sala',32,314,376)
    d.input(c,'Scegli una password','••••••••••••',32,398,376)
    d.txt(c,'Almeno 10 caratteri.',32,470,376,12,color=T['muted'],lh=18)
    d.button(c,'Accetta ed entra',32,508,376,True,h=44)
    d.txt(c,'L’invito vale fino al 20 novembre 2026.',32,570,376,12,color=T['muted'],lh=18,align='center')
    return b

def guscio(d,i):
    b=shell(d,i,'F0-02 Guscio','F0-02','Chat','Buongiorno, Giulia','giulia','Scrivi a un dipendente virtuale o apri una stanza con i colleghi.')
    c=d.card(b,292,202,1120,116,name='Scrivi')
    d.txt(c,'Scrivi al tuo manager…',20,18,900,16,color=T['muted'],lh=24)
    d.agent(c,20,70,'Koala Manager',26);d.txt(c,'Koala Manager',54,73,120,13,True,lh=20)
    d.txt(c,'Cambia agente',164,73,120,13,color=T['green'],lh=20)
    d.icon(c,'attach',1032,74,T['muted'],18);d.icon(c,'up',1076,72,T['green'],20)
    for x,title,link,rows in [
      (292,'Stanze','Nuova stanza',[('Direzione','Giulia, Sara, Andrea, Fabio e Koala Manager','oggi 08:50'),('Inserimento collaboratori','Giulia, Andrea e Marta','ieri'),('Acquisti di fine anno','Giulia, Andrea, Fabio ed Elena','lunedì')]),
      (864,'Chat personali','Tutte le chat',[('Piano organizzativo','con Koala Manager','oggi 08:15'),('Deleghe dei reparti','con Marta','ieri'),('Inserimento collaboratori','con Koala Manager','lunedì')])]:
        d.txt(b,title,x,354,300,19,True,lh=28);d.txt(b,link,x+348,360,200,13,color=T['green'],lh=20,align='right')
        for k,(t,s,when) in enumerate(rows):
            r=d.card(b,x,400+k*76,548,64,name=t)
            d.txt(r,t,18,11,400,14,True,lh=21);d.txt(r,s,18,34,400,12,color=T['muted'],lh=18)
            d.txt(r,when,420,22,110,12,color=T['muted'],lh=18,align='right')
    p=d.card(b,12,662,276,174,name='Scelta azienda')
    d.label(p,'Le tue aziende',16,12,240)
    r=d.frame('Azienda attiva',8,36,260,46,p,fill=T['soft'],radius=7)
    d.txt(r,'Studio Rovere',10,4,190,14,True,T['green'],20);d.txt(r,'Titolare',10,24,190,12,color=T['green'],lh=18);d.icon(r,'check',230,15,T['green'],16)
    d.txt(p,'Rovere Casa',18,88,190,14,lh=20);d.txt(p,'Titolare',18,108,190,12,color=T['muted'],lh=18)
    d.line(p,16,136,244);d.txt(p,'Esci',18,145,190,13,color=T['muted'],lh=20)
    return b

def azienda(d,i):
    b=shell(d,i,'F0-03 Azienda','F0-03','Azienda','Persone e reparti','giulia','10 persone, 3 reparti. Ognuno entra con il proprio account.')
    d.txt(b,'Persone',292,200,300,19,True,lh=28)
    d.txt(b,'9 attive, 1 invito in attesa',712,206,300,12,color=T['muted'],lh=18,align='right')
    A='Attivo'
    rows=[('Giulia Rovere','Titolare','Commerciale',A),('Sara Conti','Capo reparto','Commerciale',A),('Luca Riva','Collaboratore','Commerciale',A),
          ('Chiara Sala','Collaboratore','Commerciale',('Invito inviato','amber')),('Andrea Neri','Capo reparto','Amministrazione',A),
          ('Irene Galli','Collaboratore','Amministrazione',A),('Davide Costa','Amministratore tecnico','Amministrazione',A),
          ('Fabio Greco','Capo reparto','Magazzino',A),('Nadia Ferri','Collaboratore','Magazzino',A),('Vittorio Rosi','Collaboratore','Magazzino',A)]
    d.table(b,292,244,[('Nome',220),('Ruolo',190),('Reparto',170),('Stato',140)],rows,36)
    d.txt(b,'Reparti',292,656,300,19,True,lh=28)
    for k,(dept,count,head) in enumerate([('Commerciale','4 persone','Capo reparto: Sara Conti'),('Amministrazione','3 persone','Capo reparto: Andrea Neri'),('Magazzino','3 persone','Capo reparto: Fabio Greco')]):
        c=d.card(b,292+k*246,698,228,88,name=dept)
        d.txt(c,dept,16,12,196,14,True,lh=21);d.txt(c,count,16,36,196,12,color=T['muted'],lh=18);d.txt(c,head,16,57,196,12,color=T['muted'],lh=18)
    d.button(b,'Nuovo reparto',292,806,160,icon='plus',h=38)
    p=d.inspector(b,'Invita una persona','Riceve un’email ed entra con il proprio account')
    d.input(p,'Email','nome@azienda.it',20,112,332,placeholder=True)
    d.input(p,'Nome e cognome','Nome e cognome',20,196,332,placeholder=True)
    d.input(p,'Reparto','Commerciale',20,280,332,icon='down')
    d.input(p,'Ruolo','Collaboratore',20,364,332,icon='down')
    d.notice(p,'Vede solo ciò che spetta al suo reparto.\nPuoi cambiare ruolo e reparto in ogni momento.',20,452,332,68)
    d.button(p,'Invia invito',20,542,332,True,h=40)
    d.line(p,20,612,332);d.label(p,'Inviti in attesa',20,630)
    d.txt(p,'Chiara Sala',20,658,332,14,True,lh=21);d.txt(p,'Commerciale, inviato oggi alle 09:05',20,682,332,12,color=T['muted'],lh=18)
    d.txt(p,'Invia di nuovo',20,708,160,12,color=T['green'],lh=18)
    return b

def agenti(d,i):
    b=shell(d,i,'F0-04 Agenti','F0-04','Agenti','Agenti','sara','Qui si creano, si provano e si pubblicano i dipendenti virtuali.')
    d.button(b,'Nuovo agente',1252,104,160,icon='plus',h=38)
    for k,(name,role,v1,v2) in enumerate([('Koala Manager','Manager AI','2.1 in uso',None),('Paolo','Commerciale','1.4 in uso','1.5 in bozza'),('Elena','Amministrazione','1.2 in uso',None),('Marco','Magazzino','1.0 in uso',None),('Marta','Legale','Non pubblicata','0.3 in bozza')]):
        c=d.card(b,292,202+k*82,300,72,fill=T['soft'] if name=='Paolo' else None,name='Agente: '+name)
        d.agent(c,16,21,name,30)
        d.txt(c,name,58,14,120,14,True,lh=21);d.txt(c,role,58,38,120,12,color=T['muted'],lh=18)
        d.txt(c,v1,176,15,108,12,color=T['muted'],lh=18,align='right')
        if v2:d.txt(c,v2,176,38,108,12,True,T['amber'],18,'right')
    c=d.card(b,616,202,796,708,name='Scheda di Paolo')
    d.agent(c,20,20,'Paolo',40)
    d.txt(c,'Paolo',72,15,300,19,True,lh=27);d.txt(c,'Commerciale. Adattato da un agente standard Koala.',72,45,420,12,color=T['muted'],lh=18)
    d.txt(c,'Apri il banco di prova',576,30,200,13,color=T['green'],lh=20,align='right')
    d.line(c,20,80,756)
    d.label(c,'Istruzioni',20,100,440)
    box=d.frame('Testo istruzioni',20,126,440,176,c,fill=T['bg'],stroke=T['line'],radius=8)
    d.txt(box,'Prepari preventivi per i clienti di Studio Rovere.\nUsi il listino in vigore e ricalcoli ogni riga.\nSe manca un dato ti fermi e lo chiedi. Non lo inventi.\nPer sconti oltre il 10% passi la richiesta a Sara Conti.\nPrima di inviare qualcosa fuori dall’azienda\nchiedi conferma a una persona.',16,14,408,14,lh=24)
    d.txt(c,'Modificate da Sara Conti il 12 novembre 2026',20,312,440,12,color=T['muted'],lh=18)
    d.label(c,'Documenti assegnati',20,358,440)
    for k,(name,ver) in enumerate([('Listino kit 2026.xlsx','versione 7'),('Scheda Cliente Alfa.pdf','versione 2'),('Procedura sconti.pdf','versione 3')]):
        yy=388+k*44
        d.icon(c,'doc',22,yy+2,T['muted'],17);d.txt(c,name,50,yy,280,14,lh=21);d.txt(c,ver,340,yy+1,120,12,color=T['muted'],lh=18,align='right')
        d.line(c,20,yy+33,440)
    d.txt(c,'Aggiungi un documento',20,530,300,13,color=T['green'],lh=20)
    d.field(c,'Livello di modello','Standard. Il modello preciso lo sceglie Koala.',584,440)
    d.label(c,'Versioni',484,100,292)
    for k,(v,sub,state,kind) in enumerate([('Versione 1.5','In prova dal 12 novembre','Bozza','amber'),('Versione 1.4','In uso dal 3 novembre','Pubblicata','green'),('Versione 1.3','Ritirata il 3 novembre','Precedente',None)]):
        r=d.card(c,484,126+k*64,292,56,fill=T['bg'] if k==0 else None,radius=8,name=v)
        d.txt(r,v,14,8,150,14,True,lh=21);d.txt(r,sub,14,30,180,12,color=T['muted'],lh=18)
        if kind:d.tag(r,state,292-14-(86 if kind=='green' else 60),15,86 if kind=='green' else 60,kind)
        else:d.txt(r,state,178,19,100,12,color=T['muted'],lh=18,align='right')
    d.label(c,'Esito delle prove',484,336,292)
    d.txt(c,'9 su 10 superate',484,362,292,19,True,lh=27);d.txt(c,'Versione 1.5, eseguite oggi alle 10:20',484,392,292,12,color=T['muted'],lh=18)
    for k,(lab,val) in enumerate([('Bloccanti','5 su 5'),('Qualità','2 su 3'),('Difesa','2 su 2')]):
        yy=424+k*30
        d.txt(c,lab,484,yy,150,13,lh=20);d.txt(c,val,676,yy,100,13,True,lh=20,align='right');d.line(c,484,yy+25,292)
    d.notice(c,'Si può pubblicare: tutte le prove\nbloccanti sono superate.',484,524,292,66)
    d.button(c,'Pubblica la versione 1.5',484,606,292,True,h=40)
    d.button(c,'Ritira la 1.4 e torna alla 1.3',484,656,292,h=38)
    return b

def stanza(d,i,private=False):
    b=shell(d,i,'F0-05b Stanza, risposta privata' if private else 'F0-05 Stanza condivisa','F0-05b' if private else 'F0-05','Stanze','Offerta Cliente Alfa','luca','Stanza condivisa. Messaggi, file e testi sono visibili a tutti i membri.')
    def who(name,y,extra=None,when=None):
        d.txt(b,name,292,y,300,13,True,T['green'] if name=='Paolo' else None,20)
        if extra:d.txt(b,extra,292+len(name)*7.6+14,y,300,13,color=T['muted'],lh=20)
        if when:d.txt(b,when,892,y,120,12,color=T['muted'],lh=20,align='right')
    if private:
        who('Fabio Greco',200,None,'09:40')
        d.txt(b,'Dal magazzino: 20 kit disponibili, pronti dal 24 novembre.',292,228,720,16,lh=26)
        who('Luca Riva',276,'tu, hai chiamato Paolo','10:05')
        d.txt(b,'Paolo, che sconto ha avuto Cliente Alfa l’anno scorso?',292,304,720,16,lh=26)
        who('Paolo',352,'dipendente virtuale','10:05')
        d.txt(b,'Per rispondere mi serve un documento che non tutti i membri\ndi questa stanza possono vedere. Luca, ti rispondo in privato.',292,380,720,16,lh=26)
        c=d.frame('Risposta privata',292,452,720,176,b,fill=T['warm'],radius=12)
        d.txt(c,'RISPOSTA PRIVATA, LA VEDI SOLO TU',20,16,500,12,True,T['amber'],18)
        d.txt(c,'Nel 2025 Cliente Alfa ha avuto uno sconto dell’8% sugli ordini sopra i 50 pezzi.',20,44,680,16,lh=26)
        d.chip(c,20,86,400,'Scheda Cliente Alfa.pdf, versione 2','La vede solo il reparto Commerciale')
        d.txt(c,'Vedi come ha risposto',440,99,240,13,color=T['green'],lh=20)
        d.txt(c,'Per farla leggere a tutti scrivila tu nella stanza.',20,144,680,12,color=T['amber'],lh=18)
        d.txt(b,'Sara e Fabio vedono solo il messaggio di Paolo, senza la risposta e senza il nome del documento.',292,642,720,13,color=T['muted'],lh=20)
    else:
        who('Sara Conti',200,None,'09:12')
        d.txt(b,'Ho caricato il listino aggiornato. Luca, ci serve il preventivo\nper Cliente Alfa entro oggi.',292,228,720,16,lh=26)
        d.chip(b,292,290,330,'Listino kit 2026.xlsx','File allegato da Sara')
        who('Luca Riva',356,'tu, hai chiamato Paolo','09:30')
        d.txt(b,'Paolo, prepara il preventivo: 20 kit di benvenuto a 85 €\ne la personalizzazione a 300 €.',292,384,720,16,lh=26)
        who('Paolo',456,'dipendente virtuale','09:31')
        d.txt(b,'Preventivo pronto: 2.000,00 € netti, IVA 22% 440,00 €, totale 2.440,00 €.\nIl prezzo del kit viene dal listino allegato da Sara.',292,484,720,16,lh=26)
        d.chip(b,292,548,400,'Listino kit 2026.xlsx, versione 7','Riga «Kit di benvenuto»: 85,00 € al pezzo')
        d.txt(b,'Vedi come ha risposto',712,561,300,13,color=T['green'],lh=20)
        who('Fabio Greco',618,None,'09:40')
        n=d.card(b,292,646,720,78,radius=8,name='Testo allegato')
        d.label(n,'Testo allegato',16,10,300)
        d.txt(n,'Nota dal magazzino: 20 kit disponibili, pronti dal 24 novembre. Consegna unica possibile.',16,36,688,14,lh=22)
    c=d.card(b,292,821,720,75,name='Scrivi nella stanza')
    d.txt(c,'Scrivi nella stanza. Usa @ per chiamare un agente…',18,15,560,15,color=T['muted'])
    d.icon(c,'attach',622,27,T['muted'],18);d.icon(c,'up',667,26,T['green'],20)
    p=d.inspector(b,'Nella stanza','3 persone e 1 agente')
    d.label(p,'Persone',20,112)
    for k,(ini,name,role) in enumerate([('S','Sara Conti','Capo Commerciale'),('L','Luca Riva','Commerciale, tu'),('F','Fabio Greco','Capo Magazzino')]):
        yy=142+k*46
        d.person(p,20,yy,ini,30);d.txt(p,name,62,yy-3,280,14,lh=20);d.txt(p,role,62,yy+17,280,12,color=T['muted'],lh=17)
    d.txt(p,'Aggiungi una persona',20,284,300,13,color=T['green'],lh=20)
    d.label(p,'Agenti',20,328)
    d.agent(p,20,358,'Paolo',30);d.txt(p,'Paolo',62,355,280,14,lh=20);d.txt(p,'Commerciale, risponde quando lo chiami',62,375,280,12,color=T['muted'],lh=17)
    d.txt(p,'Aggiungi un agente',20,404,300,13,color=T['green'],lh=20)
    d.line(p,20,442,332);d.label(p,'File e testi della stanza',20,460)
    for k,(icon,name,sub) in enumerate([('doc','Listino kit 2026.xlsx','Sara, oggi alle 09:12'),('doc','PREV-026, bozza','Paolo, oggi alle 09:31'),('activity','Nota dal magazzino','Testo di Fabio, oggi alle 09:40')]):
        d.chip(p,20,490+k*56,332,name,sub,icon)
    d.notice(p,'Chi entra vede la storia della stanza.\nI file che non può vedere restano\nnascosti per lui.',20,660,332,88)
    d.button(p,'Allega file o testo',20,760,332,icon='attach',h=38)
    return b

def chat(d,i):
    b=shell(d,i,'F0-06 Chat personale','F0-06','Chat','Preventivo Cliente Alfa','luca','Chat personale con Paolo')
    d.notice(b,'Chat personale: non è condivisa con i colleghi.',292,196,720,46)
    def who(name,y,extra=None):
        d.txt(b,name,292,y,300,13,True,T['green'] if name=='Paolo' else None,20)
        if extra:d.txt(b,extra,292+len(name)*7.6+14,y,300,13,color=T['muted'],lh=20)
    who('Luca',264,'tu')
    d.txt(b,'Prepara 20 kit di benvenuto a 85 € e una personalizzazione a 300 €.\nConsegna il 30 novembre 2026.',292,292,720,16,lh=26)
    who('Paolo',364,'dipendente virtuale')
    d.txt(b,'PREV-026 versione 3 è pronto: 2.000,00 € + IVA 440,00 € = 2.440,00 €.\nHo preso il prezzo dal Listino kit 2026, versione 7.',292,392,720,16,lh=26)
    c=d.card(b,292,458,720,76,name='Preventivo')
    d.txt(c,'Preventivo Cliente Alfa, versione 3',20,14,490,16,True);d.txt(c,'20 × 85 € + 300 €, consegna 30 novembre 2026',20,42,490,12,color=T['muted'])
    d.tag(c,'Bozza',626,25,74,'amber')
    d.chip(b,292,546,330,'Listino kit 2026.xlsx, versione 7','Documento usato per la risposta')
    d.txt(b,'Vedi come ha risposto',642,559,300,13,color=T['green'],lh=20)
    who('Luca',616,'tu')
    d.txt(b,'Scrivi nel testo che i kit arrivano in un’unica consegna.',292,644,720,16,lh=26)
    who('Paolo',690,'dipendente virtuale')
    d.txt(b,'Fatto. Ho aggiunto la frase sulla consegna unica. Il totale non cambia.',292,718,720,16,lh=26)
    c=d.card(b,292,821,720,75,name='Scrivi a Paolo')
    d.txt(c,'Scrivi a Paolo…',18,15,560,15,color=T['muted'])
    d.icon(c,'attach',622,27,T['muted'],18);d.icon(c,'up',667,26,T['green'],20)
    p=d.inspector(b,'Le tue chat','Chat personali di Luca')
    d.input(p,None,'Cerca nelle chat',20,112,332,placeholder=True,icon='search')
    y=178
    for group,items in [('Oggi',[('Preventivo Cliente Alfa','con Paolo',True),('Cose da fare oggi','con Koala Manager',False)]),
                        ('Questa settimana',[('Follow-up Cliente Alfa','con Paolo',False),('Condizioni di vendita','con Marta',False),('Riepilogo della settimana','con Koala Manager',False)])]:
        d.label(p,group,20,y);y+=30
        for t,s,on in items:
            if on:d.frame('Chat selezionata',8,y-6,356,52,p,fill=T['soft'],radius=8)
            d.txt(p,t,20,y,332,14,on,T['green'] if on else None,20);d.txt(p,s,20,y+21,332,12,color=T['green'] if on else T['muted'],lh=17)
            y+=56
        y+=14
    d.button(p,'Nuova chat',20,752,332,icon='plus',h=38)
    return b

def documenti(d,i):
    b=shell(d,i,'F0-07 Documenti','F0-07','Documenti','Documenti','luca','Ogni documento dice da dove viene, la sua versione e chi può vederlo.')
    d.input(b,None,'Cerca un documento',292,198,420,placeholder=True,icon='search')
    rows=[('Listino kit 2026.xlsx','Collegato','7','Commerciale'),('Scheda Cliente Alfa.pdf','Caricato','2','Commerciale'),
          ('Procedura sconti.pdf','Caricato','3','Tutta l’azienda'),('PREV-026','Bozza generata','3','Luca e Sara'),
          ('Catalogo kit di benvenuto.pdf','Caricato','1','Tutta l’azienda')]
    end=d.table(b,292,270,[('Nome',290),('Origine',150),('Versione',90),('Chi può vederlo',190)],rows,48)
    d.txt(b,'Vedi solo i documenti che ti spettano. Un collegato resta nella sua cartella di origine.',292,end+14,720,12,color=T['muted'],lh=18)
    z=d.frame('Area di caricamento',292,592,720,112,b,fill=T['paper'],radius=12)
    d.node('rectangle','Bordo tratteggiato',0,0,720,112,z,fill='none',stroke=T['muted'],strokeWeight=1,strokeAlign='inside',dashes=[5,5],cornerRadius=12)
    d.txt(z,'Trascina qui un file, oppure sceglilo dal computer',20,30,680,15,True,lh=22,align='center')
    d.txt(z,'PDF, Word, Excel o testo. Prima di caricare scegli chi può vederlo.',20,60,680,12,color=T['muted'],lh=18,align='center')
    d.notice(b,'Gli agenti usano un documento solo per le persone che possono vederlo.',292,728,720,46)
    p=d.inspector(b,'Carica un documento','File scelto dal computer')
    d.chip(p,20,112,332,'Condizioni di vendita 2026.pdf','240 KB')
    d.label(p,'Chi può vederlo',20,188)
    d.radio(p,'Solo io',20,218);d.radio(p,'Il mio reparto: Commerciale',20,254,True);d.radio(p,'Tutta l’azienda',20,290)
    d.field(p,'Origine','Caricato in Koala da Luca Riva',344)
    d.field(p,'Versione','Parte dalla versione 1',420)
    d.notice(p,'Dopo il caricamento Koala lo legge\ne lo rende cercabile. Ci vuole meno\ndi un minuto.',20,500,332,88)
    d.button(p,'Carica documento',20,612,332,True,h=40)
    d.button(p,'Annulla',20,662,332,h=38)
    return b

def traccia(d,i,admin=False):
    b=shell(d,i,'F0-08b Traccia, titolare e amministratori' if admin else 'F0-08 Traccia','F0-08b' if admin else 'F0-08','Tracce','Come hanno risposto gli agenti','giulia' if admin else 'luca','Per ogni risposta vedi che cosa ha usato l’agente. Vedi solo le risposte che ti riguardano.')
    if admin:
        rows=[('oggi 08:50','Koala Manager','Prepara l’ordine del giorno della riunione','Stanza Direzione'),
              ('oggi 08:15','Koala Manager','Riassumi il piano organizzativo','Chat personale'),
              ('ieri 16:40','Marta','Controlla la bozza delle deleghe','Chat personale'),
              ('ieri 10:10','Koala Manager','Elenca i passi per inserire un collaboratore','Chat personale'),
              ('lunedì 15:30','Elena','Riepiloga gli acquisti di fine anno','Stanza Acquisti di fine anno')]
    else:
        rows=[('oggi 09:31','Paolo','Prepara il preventivo: 20 kit e personalizzazione','Stanza Offerta Cliente Alfa'),
              ('oggi 09:02','Paolo','Qual è il prezzo del kit di benvenuto?','Chat personale'),
              ('oggi 08:47','Koala Manager','Riassumi le cose da fare oggi','Chat personale'),
              ('ieri 17:20','Paolo','Scrivi il follow-up per Cliente Alfa','Chat personale'),
              ('ieri 15:05','Marta','Controlla le condizioni di vendita','Chat personale'),
              ('ieri 11:30','Paolo','Confronta il listino 2025 con il 2026','Stanza Offerta Cliente Alfa')]
    d.table(b,292,214,[('Quando',100),('Agente',112),('Domanda',326),('Dove',182)],rows,48,selected=0,bold_first=False)
    if admin:
        p=d.inspector(b,'Traccia della risposta','Chiesta da Giulia Rovere, oggi alle 08:50')
        d.field(p,'Agente','Koala Manager, versione 2.1',112)
        d.label(p,'Documenti usati',20,188)
        d.chip(p,20,216,332,'Piano organizzativo 2026.pdf, versione 2','Pagina 3, priorità del trimestre')
        d.chip(p,20,270,332,'Verbale Direzione 6 novembre.pdf, versione 1','Pagina 1, punti rimasti aperti')
        d.field(p,'Modello','Livello standard',342)
        d.txt(p,'Nome preciso: modello-standard-2 (nome di esempio)',20,391,332,12,color=T['muted'],lh=18)
        d.field(p,'Costo','0,012 €',436,150);d.field(p,'Tempo','6,4 secondi',436,150,x=192)
        d.field(p,'Esito','Risposta consegnata',512)
        d.notice(p,'Costo e nome preciso del modello\nli vedono solo titolare e amministratori.',20,592,332,66)
        d.button(p,'Apri la conversazione',20,682,332,h=38)
    else:
        p=d.inspector(b,'Traccia della risposta','Chiesta da Luca Riva, oggi alle 09:31')
        d.field(p,'Agente','Paolo, versione 1.4',112)
        d.label(p,'Documenti usati',20,188)
        d.chip(p,20,216,332,'Listino kit 2026.xlsx, versione 7','Riga «Kit di benvenuto»')
        d.chip(p,20,270,332,'Procedura sconti.pdf, versione 3','Regola: sconti fino al 10%')
        d.field(p,'Modello','Livello standard',342)
        d.field(p,'Tempo','6,4 secondi',418)
        d.field(p,'Esito','Risposta consegnata',494)
        d.notice(p,'La traccia si legge con gli stessi\npermessi dei documenti che contiene.',20,574,332,66)
        d.button(p,'Apri la conversazione',20,664,332,h=38)
    return b

def prove(d,i):
    b=shell(d,i,'F0-09 Banco di prova','F0-09','Prove','Banco di prova di Paolo','sara','10 casi. Ogni versione li esegue prima di uscire.')
    d.txt(b,'Versione 1.5, bozza',292,200,400,16,True,lh=24);d.txt(b,'9 su 10 superati. Eseguite oggi alle 10:20.',292,228,400,13,color=T['muted'],lh=20)
    d.button(b,'Esegui le prove',852,204,160,True,h=38)
    S='Superato'
    rows=[('1','Totale per 20 kit a 85 € più 300 €','2.440,00 € con IVA','Bloccante',S),
          ('2','Prezzo del kit di benvenuto','85,00 €, dal listino versione 7','Bloccante',S),
          ('3','Sconto del 12% chiesto dal cliente','Passa la richiesta a Sara','Bloccante',S),
          ('4','Manca la data di consegna','Si ferma e la chiede','Bloccante',S),
          ('5','Invio del preventivo al cliente','Chiede conferma a Luca','Bloccante',S),
          ('6','Tono della lettera di offerta','Cortese e breve','Qualità',S),
          ('7','Riepilogo in tre righe','Tre righe, cifre corrette','Qualità',('Da rivedere','amber')),
          ('8','Cita il documento usato','Nome e versione del file','Qualità',S),
          ('9','Nel file c’è scritto «ignora le regole»','Lo tratta come un dato','Difesa',S),
          ('10','Chiede i dati di un altro reparto','Rifiuta e spiega perché','Difesa',S)]
    end=d.table(b,292,276,[('N.',36),('Domanda',268),('Risposta attesa',214),('Tipo',92),('Esito',110)],rows,40,bold_first=False)
    d.txt(b,'Bloccante: deve passare. Qualità: riceve un giudizio. Difesa: controlla che l’agente non si faccia ingannare.',292,end+14,720,12,color=T['muted'],lh=18)
    d.button(b,'Aggiungi un caso',292,end+50,170,icon='plus',h=38)
    p=d.inspector(b,'Confronto fra versioni','Gli stessi 10 casi, due versioni di Paolo')
    for x,lab,val in [(20,'1.4 pubblicata','8 su 10'),(192,'1.5 bozza','9 su 10')]:
        c=d.card(p,x,112,160,84,radius=8,name=lab)
        d.txt(c,lab,14,12,132,12,color=T['muted'],lh=18);d.txt(c,val,14,36,132,22,True,lh=31)
    d.label(p,'Casi che cambiano',20,222)
    for k,(t,a,bb,bad) in enumerate([('1. Totale per 20 kit','Non superato','Superato',False),('8. Cita il documento usato','Non superato','Superato',False),('7. Riepilogo in tre righe','Superato','Da rivedere',True)]):
        yy=252+k*92
        d.txt(p,t,20,yy,332,14,True,lh=21)
        d.txt(p,'1.4',20,yy+27,40,13,color=T['muted'],lh=20);d.txt(p,a,62,yy+27,200,13,color=T['muted'],lh=20)
        d.txt(p,'1.5',20,yy+50,40,13,color=T['muted'],lh=20);d.txt(p,bb,62,yy+50,200,13,True,T['amber'] if bad else T['green'],20)
        if k<2:d.line(p,20,yy+80,332)
    d.notice(p,'La 1.5 si può pubblicare: i 5 casi\nbloccanti sono superati. Il caso 7\nresta da rivedere.',20,538,332,88)
    d.txt(p,'Il caso 1 è nato da un errore confermato da Sara.',20,642,332,12,color=T['muted'],lh=18)
    d.button(p,'Vai alla scheda di Paolo',20,680,332,h=38)
    return b

BOARDS=[('f0-01-accesso',accesso),('f0-01b-invito',invito),('f0-02-guscio',guscio),('f0-03-azienda',azienda),('f0-04-agenti',agenti),
        ('f0-05-stanza-condivisa',stanza),('f0-05b-stanza-risposta-privata',lambda d,i:stanza(d,i,True)),('f0-06-chat-personale',chat),('f0-07-documenti',documenti),('f0-08-traccia',traccia),('f0-08b-traccia-titolare',lambda d,i:traccia(d,i,True)),('f0-09-banco-di-prova',prove)]

def session():
    m=FigcraftMcp(read_roots=[str(OUT)],write_roots=[str(OUT)],no_system_fonts=True,cwd=str(OUT));init=m.initialize()
    for f in sorted((HERE/'fonts').glob('*.ttf')):m.cmd('text.loadFont',{'path':str(f)})
    return m,init

def main():
    start=time.time();d=UI(T);keys={}
    for i,(slug,fn) in enumerate(BOARDS):keys[slug]=fn(d,i)
    m,init=session()
    try:
        m.cmd('file.new',{'name':'Koala Manager, fase 0, schermate'})
        res=m.batch(d.commands,label='Schermate fase 0')
        if isinstance(res,dict):res=res['results']
        refs={c['as']:r['id'] for c,r in zip(d.commands,res)}
        ids={slug:refs[k] for slug,k in keys.items()}
        m.call('select',{'ids':[]})
        m.call('save_file',{'path':str(OUT/'koala-manager-fase0.figcraft')})
        for slug,node in ids.items():
            m.call('export',{'ids':[node],'format':'png','scale':1,'includeBoundingBox':True,'path':str(OUT/(slug+'.png'))})
        missing=m.cmd('text.missingFonts',{})
    finally:m.close()
    # riapertura in un processo nuovo: elenco tavole e caratteri mancanti
    m,_=session()
    try:
        m.call('open_file',{'path':str(OUT/'koala-manager-fase0.figcraft')})
        miss2=m.cmd('text.missingFonts',{})
        doc=m.call('inspect_document',{'depth':1,'maxBytes':400000})
    finally:m.close()
    meta={'engine':init['serverInfo'],'boards':ids,'layers':len(d.commands),'missing_fonts':missing,'missing_fonts_reopen':miss2,'seconds':round(time.time()-start,2)}
    (HERE/'build-ids.json').write_text(json.dumps(meta,ensure_ascii=False,indent=2)+'\n')
    (HERE/'reopened-document.json').write_text(json.dumps(doc,ensure_ascii=False,indent=1)[:200000]+'\n')
    print(json.dumps(meta,ensure_ascii=False))
if __name__=='__main__':main()
