import React from 'react';
import {createRoot} from 'react-dom/client';
import {App} from './App';
import {PrintAnswer} from './PrintAnswer';
import './style.css';
const print = document.getElementById('answerlens-print');
if (print) document.documentElement.classList.add('light','pdf-export');
createRoot(document.getElementById('root')!).render(print ? <PrintAnswer {...JSON.parse(print.textContent ?? '{}')}/> : <App/>);
